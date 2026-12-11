<?php

namespace App\Modules\Accounting\Application\Services;

use App\Modules\Accounting\Application\Contracts\FiscalCalendar;
use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * ACC1: an organization's accounting settings (fiscal year start month, posting on/off, posted
 * from; ACC2: the books locked through a day). The row — and the default chart of accounts — is created on first use; posted_from
 * then defaults to that day, so earlier documents are not flooded into the books.
 */
class AccountingSettings implements FiscalCalendar
{
    public function __construct(
        private readonly OrganizationDirectory $organizations,
        private readonly ChartOfAccounts $chart,
    ) {}

    /**
     * The settings, creating them (and seeding the chart) on first use.
     *
     * @return array{fiscal_year_start_month: int, posting_enabled: bool, posted_from: ?string, locked_through: ?string}
     */
    public function get(string $organizationId): array
    {
        $row = $this->row($organizationId);
        if ($row === null) {
            $this->chart->ensureSeeded($organizationId);
            DB::table('accounting_settings')->insertOrIgnore([
                'organization_id' => $organizationId,
                'fiscal_year_start_month' => 7,
                'posting_enabled' => true,
                'posted_from' => $this->today($organizationId),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $row = $this->row($organizationId);
        }

        return [
            'fiscal_year_start_month' => (int) $row->fiscal_year_start_month,
            'posting_enabled' => (bool) $row->posting_enabled,
            'posted_from' => $row->posted_from === null ? null : substr((string) $row->posted_from, 0, 10),
            'locked_through' => $row->locked_through === null ? null : substr((string) $row->locked_through, 0, 10),
        ];
    }

    /**
     * ACC2: the last locked day (Y-m-d) or null, read FOR SHARE so a journal being written and a
     * change of the lock never interleave. Creates nothing.
     */
    public function lockedThrough(string $organizationId): ?string
    {
        $value = DB::table('accounting_settings')->where('organization_id', $organizationId)->sharedLock()->value('locked_through');

        return $value === null ? null : substr((string) $value, 0, 10);
    }

    /** Whether automatic posting is on, without creating anything (default: on). */
    public function postingEnabled(string $organizationId): bool
    {
        $row = $this->row($organizationId);

        return $row === null || (bool) $row->posting_enabled;
    }

    /**
     * @param  array{fiscal_year_start_month?: int, posting_enabled?: bool, posted_from?: ?string, locked_through?: ?string}  $changes
     */
    public function update(string $organizationId, array $changes): void
    {
        $this->get($organizationId);
        DB::table('accounting_settings')->where('organization_id', $organizationId)
            ->update(array_intersect_key($changes, array_flip(['fiscal_year_start_month', 'posting_enabled', 'posted_from', 'locked_through'])) + ['updated_at' => now()]);
    }

    public function timezone(string $organizationId): string
    {
        $timezone = $this->organizations->summary($organizationId)['timezone'] ?? null;

        return is_string($timezone) && $timezone !== '' ? $timezone : (string) config('app.timezone');
    }

    public function today(string $organizationId): string
    {
        return CarbonImmutable::now($this->timezone($organizationId))->toDateString();
    }

    /**
     * First day of the fiscal year containing $date (Y-m-d). BR1: reads the saved start month
     * (default July) without creating the settings row, so sale numbering never seeds the books.
     */
    public function fiscalYearStart(string $organizationId, string $date): string
    {
        $month = (int) ($this->row($organizationId)?->fiscal_year_start_month ?? 7);
        $day = CarbonImmutable::createFromFormat('!Y-m-d', $date);
        $start = $day->setDate($day->year, $month, 1);

        return ($start->greaterThan($day) ? $start->subYear() : $start)->toDateString();
    }

    private function row(string $organizationId): ?object
    {
        return DB::table('accounting_settings')->where('organization_id', $organizationId)->first();
    }
}
