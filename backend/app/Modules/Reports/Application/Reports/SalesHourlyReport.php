<?php

namespace App\Modules\Reports\Application\Reports;

use App\Modules\Reports\Application\ReportContext;
use App\Modules\Reports\Application\ReportResult;
use App\Modules\Reports\Application\Support\Sql;
use App\Modules\Reports\Domain\ReportColumn;
use App\Modules\Reports\Domain\ReportDefinition;
use App\Modules\Reports\Domain\ReportGroup;
use App\Modules\Reports\Domain\ReportParam;

/**
 * R2: sales by hour of the day over the period (organization time): one row per hour, 00:00
 * to 23:00, hours without a sale included with zeros so the shape of the day reads straight
 * off. Sales count at the hour they were rung up (`sold_at`), returns at the hour they were
 * decided, web orders at the hour they were delivered. `share` is the hour's part of net sales.
 */
class SalesHourlyReport extends SalesReport
{
    public const FIGURES = ['orders', 'quantity', 'gross_sales', 'discounts', 'returns', 'net_sales', 'tax', 'average_ticket'];

    public function definition(): ReportDefinition
    {
        return new ReportDefinition(
            key: 'sales_hourly',
            title: 'Sales by hour',
            description: 'Sales per hour of the day over the period: when the shop is busiest and what each hour brings in.',
            group: ReportGroup::Sales,
            permission: 'reports.view',
            params: [ReportParam::dateFrom(), ReportParam::dateTo(), ReportParam::branch(), ReportParam::store(), ReportParam::channel()],
            columns: [
                ReportColumn::text('hour', 'Hour'),
                ...self::figureColumns(self::FIGURES),
                ReportColumn::percent('share', 'Share of net sales'),
            ],
            defaultSort: 'hour',
            paginated: false,
        );
    }

    public function run(ReportContext $context): ReportResult
    {
        $byHour = [];
        foreach ($this->facts->aggregate($context, ['hour']) as $agg) {
            $byHour[(int) $agg['hour']] = $agg;
        }
        $totals = $this->facts->totals($context);

        $rows = [];
        for ($h = 0; $h < 24; $h++) {
            $agg = $byHour[$h] ?? self::emptyAggregate();
            $rows[] = [
                'hour_of_day' => $h,
                'hour' => sprintf('%02d:00–%02d:59', $h, $h),
            ] + self::figures($agg, self::FIGURES) + ['share' => Sql::percent($agg['net_sales'], $totals['net_sales'])];
        }

        return ReportResult::rows($rows, self::figures($totals, self::FIGURES) + ['share' => Sql::percent($totals['net_sales'], $totals['net_sales'])]);
    }
}
