<?php

namespace App\Modules\Reports\Application\Reports;

use App\Modules\Reports\Application\Contracts\Report;
use App\Modules\Reports\Application\ReportContext;
use App\Modules\Reports\Application\ReportResult;
use App\Modules\Reports\Domain\ReportColumn;
use App\Modules\Reports\Domain\ReportDefinition;
use App\Modules\Reports\Domain\ReportGroup;
use App\Modules\Reports\Domain\ReportParam;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * R2: the loyalty liability as of now — every customer holding points, with the points'
 * money value at the program's point value (what the shop owes in discounts if everyone
 * redeemed today), the tier the customer has reached on lifetime points, and the last time
 * the account moved. Customers with no balance are left out. Meta carries `point_value`
 * and whether the program is switched on (points can still be owed while it is off).
 */
class LoyaltyLiabilityReport implements Report
{
    public function definition(): ReportDefinition
    {
        return new ReportDefinition(
            key: 'loyalty_liability',
            title: 'Loyalty liability',
            description: 'Points every customer holds and what they are worth at the point value: the discounts the shop owes.',
            group: ReportGroup::Customers,
            permission: 'reports.view',
            params: [ReportParam::customer()],
            columns: [
                ReportColumn::text('customer', 'Customer'),
                ReportColumn::text('code', 'Code'),
                ReportColumn::text('phone', 'Phone'),
                ReportColumn::text('tier', 'Tier'),
                ReportColumn::number('balance', 'Points'),
                ReportColumn::money('value', 'Value'),
                ReportColumn::number('lifetime_earned', 'Earned (lifetime)'),
                ReportColumn::number('lifetime_redeemed', 'Redeemed (lifetime)'),
                ReportColumn::date('last_activity_on', 'Last activity'),
            ],
            defaultSort: '-balance',
        );
    }

    public function run(ReportContext $context): ReportResult
    {
        $settings = DB::table('loyalty_settings')->where('organization_id', $context->organizationId)->first(['is_enabled', 'point_value']);
        $pointValue = Decimal::round((string) ($settings?->point_value ?? '1'), 2);
        $tiers = DB::table('loyalty_tiers')->where('organization_id', $context->organizationId)->orderBy('min_points')->get(['name', 'min_points'])->all();

        $lastMoves = DB::table('loyalty_transactions')
            ->where('organization_id', $context->organizationId)
            ->groupBy('customer_id')
            ->selectRaw('customer_id, MAX(created_at) as last_at');
        $accounts = DB::table('loyalty_accounts as a')
            ->join('customers as c', 'c.id', '=', 'a.customer_id')
            ->leftJoinSub($lastMoves, 'm', 'm.customer_id', '=', 'a.customer_id')
            ->where('a.organization_id', $context->organizationId)
            ->where('a.balance', '>', 0)
            ->when($context->param('customer_id'), fn (Builder $q, string $id) => $q->where('a.customer_id', $id))
            ->get(['a.customer_id', 'a.balance', 'a.lifetime_earned', 'a.lifetime_redeemed', 'c.name', 'c.code', 'c.phone', 'm.last_at']);

        $rows = [];
        $totals = ['customers' => 0, 'balance' => 0, 'lifetime_earned' => 0, 'lifetime_redeemed' => 0];
        foreach ($accounts as $a) {
            $balance = (int) $a->balance;
            $earned = (int) $a->lifetime_earned;
            $tier = null;
            foreach ($tiers as $t) {
                if ((int) $t->min_points <= $earned) {
                    $tier = $t->name;
                }
            }
            $rows[] = [
                'customer_id' => $a->customer_id,
                'customer' => $a->name,
                'code' => $a->code,
                'phone' => $a->phone,
                'tier' => $tier,
                'balance' => $balance,
                'value' => Decimal::round(Decimal::mul((string) $balance, $pointValue, 4), 2),
                'lifetime_earned' => $earned,
                'lifetime_redeemed' => (int) $a->lifetime_redeemed,
                'last_activity_on' => $a->last_at === null ? null : CarbonImmutable::parse($a->last_at, 'UTC')->setTimezone($context->timezone)->toDateString(),
            ];
            $totals['customers']++;
            $totals['balance'] += $balance;
            $totals['lifetime_earned'] += $earned;
            $totals['lifetime_redeemed'] += (int) $a->lifetime_redeemed;
        }
        $totals['value'] = Decimal::round(Decimal::mul((string) $totals['balance'], $pointValue, 4), 2);

        return ReportResult::rows($rows, $totals, meta: [
            'point_value' => $pointValue,
            'program_enabled' => (bool) ($settings?->is_enabled ?? false),
        ]);
    }
}
