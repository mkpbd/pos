<?php

namespace App\Modules\Accounting\Presentation\Http\Exports;

use App\Modules\Shared\Application\Export\ExportColumn;
use App\Modules\Shared\Infrastructure\Http\Exports\FilterSummary;
use App\Modules\Shared\Infrastructure\Http\Exports\ListExport;
use Illuminate\Http\Request;

/**
 * GET /accounting/ledger/{account}?export=csv|xlsx|pdf — the account's ledger lines with their
 * running balance, framed by an "Opening balance" row (dated date_from) and a "Closing balance"
 * row (dated date_to, with the period's debit and credit totals).
 */
class LedgerExport extends ListExport
{
    private string $account = '';

    /**
     * @param  array{account: array<string, mixed>, date_from: string, date_to: string, opening_balance: string, lines: list<array<string, mixed>>, total_debit: string, total_credit: string, closing_balance: string}  $ledger
     * @return list<array<string, mixed>>
     */
    public function rows(array $ledger): array
    {
        $this->account = trim(($ledger['account']['code'] ?? '').' '.($ledger['account']['name'] ?? ''));

        return [
            ['date' => $ledger['date_from'], 'memo' => 'Opening balance', 'balance' => $ledger['opening_balance']],
            ...array_map(fn (array $line) => [
                'date' => $line['date'],
                'journal' => $line['journal']['number'],
                'memo' => trim($line['memo'].($line['description'] !== null && $line['description'] !== '' ? ' — '.$line['description'] : '')),
                'source' => $line['source'] === null ? null : trim($line['source']['type'].' '.($line['source']['number'] ?? '')),
                'debit' => $line['debit'],
                'credit' => $line['credit'],
                'balance' => $line['balance'],
            ], $ledger['lines']),
            ['date' => $ledger['date_to'], 'memo' => 'Closing balance', 'debit' => $ledger['total_debit'], 'credit' => $ledger['total_credit'], 'balance' => $ledger['closing_balance']],
        ];
    }

    public function name(): string
    {
        return 'account-ledger';
    }

    public function title(): string
    {
        return 'Account ledger — '.$this->account;
    }

    public function columns(): array
    {
        return [
            ExportColumn::date('date', 'Date'),
            ExportColumn::text('journal', 'Journal'),
            ExportColumn::text('memo', 'Memo / description'),
            ExportColumn::text('source', 'Source'),
            ExportColumn::money('debit', 'Debit'),
            ExportColumn::money('credit', 'Credit'),
            ExportColumn::money('balance', 'Balance'),
        ];
    }

    public function filters(Request $request): array
    {
        return FilterSummary::of($request)->add('Account', $this->account)->dates('date_from', 'date_to')->all();
    }
}
