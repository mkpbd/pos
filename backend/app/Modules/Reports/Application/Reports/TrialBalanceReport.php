<?php

namespace App\Modules\Reports\Application\Reports;

use App\Modules\Reports\Application\Contracts\Report;
use App\Modules\Reports\Application\ReportContext;
use App\Modules\Reports\Application\ReportResult;
use App\Modules\Reports\Application\Support\JournalBalances;
use App\Modules\Reports\Domain\ReportColumn;
use App\Modules\Reports\Domain\ReportDefinition;
use App\Modules\Reports\Domain\ReportGroup;
use App\Modules\Reports\Domain\ReportParam;
use App\Modules\Shared\Domain\ValueObjects\Decimal;

/**
 * ACC1: trial balance as of a day, from the journals — each account's net balance in the debit
 * or the credit column; the grand totals are equal (meta.balanced). Needs `accounting.view`.
 */
class TrialBalanceReport implements Report
{
    public function definition(): ReportDefinition
    {
        return new ReportDefinition(
            key: 'trial_balance',
            title: 'Trial balance',
            description: 'Debit and credit balance of every account as of a day, from the journals; the two totals are equal.',
            group: ReportGroup::Finance,
            permission: 'accounting.view',
            params: [self::asOf(), ReportParam::branch()],
            columns: [
                ReportColumn::text('code', 'Code'),
                ReportColumn::text('account', 'Account'),
                ReportColumn::text('type', 'Type'),
                ReportColumn::money('debit', 'Debit'),
                ReportColumn::money('credit', 'Credit'),
            ],
            defaultSort: 'code',
            paginated: false,
        );
    }

    public static function asOf(): ReportParam
    {
        return new ReportParam('as_of', 'As of', 'date');
    }

    public function run(ReportContext $context): ReportResult
    {
        $asOf = (string) ($context->param('as_of') ?? $context->today());
        $rows = [];
        $debit = $credit = '0.00';
        foreach (JournalBalances::accounts($context, null, $asOf) as $a) {
            $net = Decimal::sub($a->debit, $a->credit, 2);
            if (Decimal::isZero($net)) {
                continue;
            }
            $row = [
                'account_id' => $a->id,
                'code' => $a->code,
                'account' => $a->name,
                'type' => $a->type,
                'debit' => Decimal::isNegative($net) ? '0.00' : $net,
                'credit' => Decimal::isNegative($net) ? Decimal::negate($net, 2) : '0.00',
            ];
            $debit = Decimal::add($debit, $row['debit'], 2);
            $credit = Decimal::add($credit, $row['credit'], 2);
            $rows[] = $row;
        }

        return ReportResult::rows($rows, ['debit' => $debit, 'credit' => $credit], meta: [
            'as_of' => $asOf,
            'balanced' => Decimal::compare($debit, $credit) === 0,
        ]);
    }
}
