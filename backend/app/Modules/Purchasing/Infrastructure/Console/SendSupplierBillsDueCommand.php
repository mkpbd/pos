<?php

namespace App\Modules\Purchasing\Infrastructure\Console;

use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Purchasing\Application\Queries\SupplierBillsDue;
use App\Modules\Purchasing\Infrastructure\Notifications\SupplierBillsDueNotification;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Persistence\AlertRun;
use App\Modules\Suppliers\Application\Contracts\SupplierDirectory;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Throwable;

/**
 * SC4a: the daily "Supplier bills due" alert (R1 alerts). Scheduled hourly; an organization is
 * handled from 08:00 in its own timezone unless `alerts.supplier_bills_due` is off, once per local
 * day (claim `supplier_bills_due`). Users with `purchases.pay` get one in-app notification with
 * the bills overdue and due within `alerts.supplier_bills_days_ahead` days in their branch scope
 * (counts, amounts, the first five by due date); users who see none get nothing.
 */
class SendSupplierBillsDueCommand extends Command
{
    public const LOCAL_HOUR = 8;

    protected $signature = 'purchasing:supplier-bills-due {--any-hour : Ignore the 08:00 local start (manual runs)}';

    protected $description = 'Remind the people who pay suppliers about bills overdue and due soon (once a day per organization)';

    public function handle(OrganizationDirectory $organizations, UserDirectory $users, SupplierDirectory $suppliers, TenantContext $tenant, SupplierBillsDue $due): int
    {
        $sent = 0;
        foreach ($organizations->activeIds() as $organizationId) {
            try {
                $alerts = $organizations->alertSettings($organizationId);
                $timezone = $organizations->summary($organizationId)['timezone'] ?? null;
                $timezone = is_string($timezone) && $timezone !== '' ? $timezone : (string) config('app.timezone');
                $local = CarbonImmutable::now($timezone);
                if (! $alerts['supplier_bills_due'] || ($local->hour < self::LOCAL_HOUR && ! $this->option('any-hour'))) {
                    continue;
                }
                $day = $local->toDateString();
                if (AlertRun::claimed('supplier_bills_due', $organizationId, $day)) {
                    continue;
                }
                $days = $alerts['supplier_bills_days_ahead'];
                $bills = $due->bills($organizationId, $timezone, $day, $days);
                if ($bills->isEmpty() || ! AlertRun::claim($organizationId, 'supplier_bills_due', $organizationId, $day)) {
                    continue;
                }
                $names = array_map(fn (array $s) => $s['name'], $suppliers->summaries($organizationId, $bills->pluck('supplier_id')->unique()->values()->all()));

                foreach ($users->withPermission($organizationId, 'purchases.pay') as $user) {
                    if (! $user instanceof TenantUser) {
                        continue;
                    }
                    try {
                        $digest = $tenant->runAs($organizationId, fn () => $due->digest($bills, $user->accessibleBranchIds(), $day, $names));
                        if ($digest !== null) {
                            $user->notify(new SupplierBillsDueNotification(self::payload($digest, $day, $days)));
                            $sent++;
                        }
                    } catch (Throwable $e) {
                        report($e);
                    }
                }
            } catch (Throwable $e) {
                report($e);
            }
        }

        $this->info("Sent {$sent} supplier bills due alert(s).");

        return self::SUCCESS;
    }

    /**
     * @param  array{overdue_count: int, overdue_amount: string, due_soon_count: int, due_soon_amount: string, items: list<array<string, mixed>>}  $digest
     * @return array<string, mixed>
     */
    public static function payload(array $digest, string $day, int $days): array
    {
        $bills = fn (int $n) => $n.' bill'.($n === 1 ? '' : 's');

        return [
            'title' => 'Supplier bills due',
            'message' => sprintf('%s overdue (%s); %s due within %d day%s (%s).', $bills($digest['overdue_count']), $digest['overdue_amount'],
                $bills($digest['due_soon_count']), $days, $days === 1 ? '' : 's', $digest['due_soon_amount']),
            'days_ahead' => $days,
        ] + $digest + ['date' => $day, 'link' => '/purchasing/bills'];
    }
}
