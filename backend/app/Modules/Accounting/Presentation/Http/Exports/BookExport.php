<?php

namespace App\Modules\Accounting\Presentation\Http\Exports;

use App\Modules\Accounting\Application\Statements\BookListings;
use App\Modules\Shared\Application\Export\ExportColumn;
use App\Modules\Shared\Infrastructure\Http\Exports\FilterSummary;
use App\Modules\Shared\Infrastructure\Http\Exports\ListExport;
use Illuminate\Http\Request;

/**
 * ACC3c: GET /accounting/statements/general_ledger|day_book?export=xlsx|csv|pdf — one row per
 * journal line. General ledger: each account framed by its opening and closing balance rows,
 * with a running balance. Day book: the journal's date, number and memo on each line.
 */
class BookExport extends ListExport
{
    private string $book = BookListings::DAY_BOOK;

    private string $title = '';

    /**
     * @param  array<string, mixed>  $listing
     * @return list<array<string, mixed>>
     */
    public function rows(string $book, string $title, array $listing): array
    {
        $this->book = $book;
        $this->title = $title;
        $out = [];
        if ($book === BookListings::GENERAL_LEDGER) {
            foreach ($listing['accounts'] as $a) {
                $account = trim($a['account']['code'].' '.$a['account']['name']);
                $out[] = ['account' => $account, 'memo' => 'Opening balance', 'balance' => $a['opening_balance']];
                foreach ($a['lines'] as $l) {
                    $out[] = ['account' => $account, 'date' => $l['date'], 'journal' => $l['journal']['number'], 'memo' => self::memo($l['memo'], $l['description']),
                        'debit' => $l['debit'], 'credit' => $l['credit'], 'balance' => $l['balance']];
                }
                $out[] = ['account' => $account, 'memo' => 'Closing balance', 'debit' => $a['total_debit'], 'credit' => $a['total_credit'], 'balance' => $a['closing_balance']];
            }
        } else {
            foreach ($listing['journals'] as $j) {
                foreach ($j['lines'] as $l) {
                    $out[] = ['date' => $j['date'], 'journal' => $j['number'], 'account' => trim($l['account']['code'].' '.$l['account']['name']),
                        'memo' => self::memo($j['memo'], $l['description']), 'debit' => $l['debit'], 'credit' => $l['credit']];
                }
            }
        }
        $out[] = ['memo' => 'Total', 'debit' => $listing['total_debit'], 'credit' => $listing['total_credit']];

        return $out;
    }

    private static function memo(?string $memo, ?string $description): string
    {
        return trim(($memo ?? '').($description !== null && $description !== '' ? ' — '.$description : ''), ' —');
    }

    public function name(): string
    {
        return str_replace('_', '-', $this->book);
    }

    public function title(): string
    {
        return $this->title;
    }

    public function columns(): array
    {
        $ledger = $this->book === BookListings::GENERAL_LEDGER;

        return [
            ...($ledger ? [ExportColumn::text('account', 'Account')] : []),
            ExportColumn::date('date', 'Date'),
            ExportColumn::text('journal', 'Journal'),
            ...($ledger ? [] : [ExportColumn::text('account', 'Account')]),
            ExportColumn::text('memo', 'Memo / description'),
            ExportColumn::money('debit', 'Debit'),
            ExportColumn::money('credit', 'Credit'),
            ...($ledger ? [ExportColumn::money('balance', 'Balance')] : []),
        ];
    }

    public function filters(Request $request): array
    {
        return FilterSummary::of($request)->dates('date_from', 'date_to')->all();
    }
}
