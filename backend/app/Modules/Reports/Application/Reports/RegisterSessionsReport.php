<?php

namespace App\Modules\Reports\Application\Reports;

use App\Modules\Reports\Application\Contracts\Report;
use App\Modules\Reports\Application\ReportContext;
use App\Modules\Reports\Application\ReportResult;
use App\Modules\Reports\Application\ReportRunner;
use App\Modules\Reports\Application\Support\Sql;
use App\Modules\Reports\Domain\ReportColumn;
use App\Modules\Reports\Domain\ReportDefinition;
use App\Modules\Reports\Domain\ReportGroup;
use App\Modules\Reports\Domain\ReportParam;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * R2: the Z reports as a list — one row per register session opened in the period (paged in
 * SQL): register, branch, who opened it, when it opened and closed, the sales rung up and the
 * takings through the till (every method, in minus out, drawer movements and safe drops
 * aside), then the cash reconciliation as on the session's own report: opening float, cash
 * in and out (all cash, movements included), safe drops, expected, counted and variance.
 * An open session shows the expected cash as of now and no count. Rows link to the session
 * (`document_type` `register_session`).
 */
class RegisterSessionsReport implements Report
{
    private const MOVEMENTS = "('cash_in', 'cash_out', 'safe_drop')";

    public function definition(): ReportDefinition
    {
        return new ReportDefinition(
            key: 'register_sessions',
            title: 'Register sessions',
            description: 'Every till session in the period with its sales, takings, cash in and out, expected and counted cash and the variance.',
            group: ReportGroup::Finance,
            permission: 'reports.view',
            params: [
                ReportParam::dateFrom(), ReportParam::dateTo(), ReportParam::branch(), ReportParam::cashier(),
                ReportParam::enum('status', 'Status', ['open' => 'Open', 'closed' => 'Closed']),
            ],
            columns: [
                ReportColumn::dateTime('opened_at', 'Opened'),
                ReportColumn::text('document', 'Session'),
                ReportColumn::text('register', 'Register'),
                ReportColumn::text('branch', 'Branch'),
                ReportColumn::text('cashier', 'Opened by'),
                ReportColumn::dateTime('closed_at', 'Closed'),
                ReportColumn::text('status', 'Status'),
                ReportColumn::number('sales', 'Sales'),
                ReportColumn::money('takings', 'Takings'),
                ReportColumn::money('opening_float', 'Opening float'),
                ReportColumn::money('cash_in', 'Cash in'),
                ReportColumn::money('cash_out', 'Cash out'),
                ReportColumn::money('safe_drops', 'Safe drops'),
                ReportColumn::money('expected_cash', 'Expected cash'),
                ReportColumn::money('counted_cash', 'Counted cash'),
                ReportColumn::money('variance', 'Variance'),
            ],
            defaultSort: '-opened_at',
        );
    }

    public function run(ReportContext $context): ReportResult
    {
        $query = $this->base($context)
            ->join('cash_registers as r', 'r.id', '=', 's.cash_register_id')
            ->join('branches as b', 'b.id', '=', 's.branch_id')
            ->leftJoin('users as u', 'u.id', '=', 's.opened_by')
            ->select([
                's.id', 's.number', 's.status', 's.opened_at', 's.closed_at', 's.opening_float', 's.counted_cash', 's.variance',
                's.cash_register_id', 's.branch_id', 's.opened_by', 'r.code as register_code', 'r.name as register_name', 'b.name as branch_name', 'u.name as cashier_name',
                'p.sales', 'p.takings', 'p.cash_in', 'p.cash_out', 'p.safe_drops',
            ])
            ->selectRaw($this->expected().' as expected_cash');

        $sum = $this->base($context)
            ->selectRaw('COUNT(*) as sessions, SUM(p.sales) as sales, SUM(p.takings) as takings, SUM(s.opening_float) as opening_float, SUM(p.cash_in) as cash_in, '
                .'SUM(p.cash_out) as cash_out, SUM(p.safe_drops) as safe_drops, SUM('.$this->expected().') as expected_cash, SUM(s.counted_cash) as counted_cash, SUM(s.variance) as variance')
            ->first();
        $totals = [
            'sessions' => (int) ($sum?->sessions ?? 0),
            'sales' => (int) ($sum?->sales ?? 0),
            'takings' => Sql::money($sum?->takings),
            'opening_float' => Sql::money($sum?->opening_float),
            'cash_in' => Sql::money($sum?->cash_in),
            'cash_out' => Sql::money($sum?->cash_out),
            'safe_drops' => Sql::money($sum?->safe_drops),
            'expected_cash' => Sql::money($sum?->expected_cash),
            'counted_cash' => Sql::money($sum?->counted_cash),
            'variance' => Sql::money($sum?->variance),
        ];

        $timezone = $context->timezone;
        $local = fn (?string $at) => $at === null ? null : CarbonImmutable::parse($at, 'UTC')->setTimezone($timezone)->toIso8601String();

        return ReportResult::query(
            $query,
            fn (Collection $rows) => $rows->map(fn ($s) => [
                'id' => $s->id,
                'document_type' => 'register_session',
                'document_id' => $s->id,
                'document' => $s->number,
                'opened_at' => $local($s->opened_at),
                'closed_at' => $local($s->closed_at),
                'register_id' => $s->cash_register_id,
                'register' => $s->register_code.' — '.$s->register_name,
                'branch_id' => $s->branch_id,
                'branch' => $s->branch_name,
                'cashier_id' => $s->opened_by,
                'cashier' => $s->cashier_name ?? 'Unknown user',
                'status_code' => $s->status,
                'status' => $s->status === 'open' ? 'Open' : 'Closed',
                'sales' => (int) ($s->sales ?? 0),
                'takings' => Sql::money($s->takings),
                'opening_float' => Sql::money($s->opening_float),
                'cash_in' => Sql::money($s->cash_in),
                'cash_out' => Sql::money($s->cash_out),
                'safe_drops' => Sql::money($s->safe_drops),
                'expected_cash' => Sql::money($s->expected_cash),
                'counted_cash' => $s->counted_cash === null ? null : Sql::money($s->counted_cash),
                'variance' => $s->variance === null ? null : Sql::money($s->variance),
            ])->values()->all(),
            [
                'opened_at' => 's.opened_at', 'document' => 's.number', 'register' => 'r.code', 'branch' => 'b.name', 'cashier' => 'u.name',
                'closed_at' => 's.closed_at', 'status' => 's.status', 'sales' => 'p.sales', 'takings' => 'p.takings', 'opening_float' => 's.opening_float',
                'cash_in' => 'p.cash_in', 'cash_out' => 'p.cash_out', 'safe_drops' => 'p.safe_drops', 'expected_cash' => $this->expected(),
                'counted_cash' => 's.counted_cash', 'variance' => 's.variance', ReportRunner::TIEBREAK => 's.id',
            ],
            $totals,
        );
    }

    /** Expected cash: the closed figure, or opening float + cash in − cash out while open (as DrawerCash). */
    private function expected(): string
    {
        return 'COALESCE(s.expected_cash, s.opening_float + COALESCE(p.cash_in, 0) - COALESCE(p.cash_out, 0))';
    }

    private function base(ReportContext $context): Builder
    {
        $payments = DB::table('payments')
            ->where('organization_id', $context->organizationId)
            ->whereNotNull('cash_register_session_id')
            ->groupBy('cash_register_session_id')
            ->selectRaw('cash_register_session_id, '
                ."COUNT(DISTINCT CASE WHEN source_type = 'sale' THEN source_id END) as sales, "
                .'SUM(CASE WHEN source_type IN '.self::MOVEMENTS." THEN 0 WHEN direction = 'in' THEN amount ELSE -amount END) as takings, "
                ."SUM(CASE WHEN method = 'cash' AND direction = 'in' THEN amount ELSE 0 END) as cash_in, "
                ."SUM(CASE WHEN method = 'cash' AND direction = 'out' THEN amount ELSE 0 END) as cash_out, "
                ."SUM(CASE WHEN source_type = 'safe_drop' THEN amount ELSE 0 END) as safe_drops");

        $query = DB::table('cash_register_sessions as s')
            ->leftJoinSub($payments, 'p', 'p.cash_register_session_id', '=', 's.id')
            ->where('s.organization_id', $context->organizationId)
            ->where('s.opened_at', '>=', $context->fromInstant())
            ->where('s.opened_at', '<', $context->toInstant());
        $context->scopeBranches($query, 's.branch_id');

        return $query
            ->when($context->param('cashier_id'), fn (Builder $q, string $id) => $q->where('s.opened_by', $id))
            ->when($context->param('status'), fn (Builder $q, string $status) => $q->where('s.status', $status));
    }
}
