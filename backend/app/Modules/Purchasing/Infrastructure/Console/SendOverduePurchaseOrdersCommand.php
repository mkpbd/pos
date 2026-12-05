<?php

namespace App\Modules\Purchasing\Infrastructure\Console;

use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Purchasing\Application\Queries\ExpectedDeliveries;
use App\Modules\Purchasing\Infrastructure\Notifications\OverduePurchaseOrdersNotification;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Localization\LocalizedText;
use App\Modules\Shared\Infrastructure\Persistence\AlertRun;
use App\Modules\Suppliers\Application\Contracts\SupplierDirectory;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Throwable;

/**
 * SC5: the daily "Overdue purchase orders" alert (R1 alerts). Scheduled hourly; an organization
 * is handled from 08:00 in its own timezone unless `alerts.purchase_orders_overdue` is off, once
 * per local day (claim `purchase_orders_overdue`). Users with `purchases.manage` get one in-app
 * notification with the open orders at least a day past their expected date and the follow-ups
 * due (ExpectedDeliveries) in their branch scope; users who see none get nothing.
 */
class SendOverduePurchaseOrdersCommand extends Command
{
    public const LOCAL_HOUR = 8;

    protected $signature = 'purchasing:overdue-orders {--any-hour : Ignore the 08:00 local start (manual runs)}';

    protected $description = 'Tell purchasing staff about late purchase orders and follow-ups due (once a day per organization)';

    public function handle(OrganizationDirectory $organizations, UserDirectory $users, SupplierDirectory $suppliers, ExpectedDeliveries $deliveries): int
    {
        $sent = 0;
        foreach ($organizations->activeIds() as $organizationId) {
            try {
                $alerts = $organizations->alertSettings($organizationId);
                $timezone = $organizations->summary($organizationId)['timezone'] ?? null;
                $local = CarbonImmutable::now(is_string($timezone) && $timezone !== '' ? $timezone : (string) config('app.timezone'));
                if (! $alerts['purchase_orders_overdue'] || ($local->hour < self::LOCAL_HOUR && ! $this->option('any-hour'))) {
                    continue;
                }
                $day = $local->toDateString();
                if (AlertRun::claimed('purchase_orders_overdue', $organizationId, $day)) {
                    continue;
                }
                [$overdue, $due] = $deliveries->forAlert($organizationId, $day);
                if (($overdue->isEmpty() && $due->isEmpty()) || ! AlertRun::claim($organizationId, 'purchase_orders_overdue', $organizationId, $day)) {
                    continue;
                }
                $names = array_map(fn (array $s) => $s['name'], $suppliers->summaries($organizationId, $overdue->merge($due)->pluck('supplier_id')->unique()->values()->all()));

                foreach ($users->withPermission($organizationId, 'purchases.manage') as $user) {
                    if (! $user instanceof TenantUser) {
                        continue;
                    }
                    try {
                        $digest = $deliveries->digest($overdue, $due, $user->accessibleBranchIds(), $day, $names);
                        if ($digest !== null) {
                            $user->notify(new OverduePurchaseOrdersNotification(self::payload($digest, $day)));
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

        $this->info("Sent {$sent} overdue purchase order alert(s).");

        return self::SUCCESS;
    }

    /**
     * @param  array{overdue_count: int, most_days_late: int, follow_ups_due_count: int, items: list<array<string, mixed>>, follow_ups: list<array<string, mixed>>}  $digest
     * @return array<string, mixed>
     */
    public static function payload(array $digest, string $day): array
    {
        $orders = $digest['overdue_count'];
        $followUps = $digest['follow_ups_due_count'];

        return [
            'title' => new LocalizedText('notifications.overdue_purchase_orders.title'),
            'message' => new LocalizedText('notifications.overdue_purchase_orders.'.($orders > 0 ? 'message' : 'message_none_late'), [
                'orders' => LocalizedText::choice('notifications.overdue_purchase_orders.orders', $orders),
                'late' => LocalizedText::choice('notifications.overdue_purchase_orders.late', (int) ($digest['most_days_late'] ?? 0)),
                'follow_ups' => LocalizedText::choice('notifications.overdue_purchase_orders.follow_ups', $followUps),
            ]),
        ] + $digest + ['date' => $day, 'link' => '/purchasing/expected-deliveries'];
    }
}
