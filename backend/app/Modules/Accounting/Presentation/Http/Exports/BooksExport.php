<?php

namespace App\Modules\Accounting\Presentation\Http\Exports;

use App\Modules\Accounting\Domain\AccountType;
use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Infrastructure\Export\CsvExportWriter;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Database\Query\JoinClause;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use XMLWriter;

/**
 * ACC2 §3: the journals of a date range (and branch scope) for another accounting package,
 * ordered by date and number, with the stored figures as written (never float-formatted):
 *   tally      — Tally Prime / ERP 9 import XML: a LEDGER master per used account (grouped by
 *                type / system key), then a Journal VOUCHER per journal (debit amounts negative,
 *                Tally's sign convention). Party lines use the control account.
 *   quickbooks — QuickBooks Online journal import CSV.
 *   csv        — a generic flat CSV, one row per journal line.
 */
class BooksExport
{
    public const FORMATS = ['tally', 'quickbooks', 'csv'];

    /**
     * Writes the export to $path.
     *
     * @param  list<string>|null  $branchIds
     * @return int the number of journal lines written
     */
    public function write(string $format, string $organizationId, ?array $branchIds, string $from, string $to, string $path): int
    {
        $handle = fopen($path, 'wb');
        if ($handle === false) {
            throw new RuntimeException('Cannot open the export file for writing.');
        }

        try {
            return match ($format) {
                'tally' => $this->tally($handle, $organizationId, $branchIds, $from, $to),
                'quickbooks' => $this->quickbooks($handle, $organizationId, $branchIds, $from, $to),
                default => $this->csv($handle, $organizationId, $branchIds, $from, $to),
            };
        } finally {
            fclose($handle);
        }
    }

    /**
     * The number of journal lines in the range.
     *
     * @param  list<string>|null  $branchIds
     */
    public function count(string $organizationId, ?array $branchIds, string $from, string $to): int
    {
        return $this->scoped($organizationId, $branchIds, $from, $to)->count();
    }

    /** The Tally group of an account. */
    public static function tallyGroup(object $account): string
    {
        $key = $account->system_key;
        if ($key === SystemAccount::CASH) {
            return 'Cash-in-Hand';
        }
        if ($account->type === AccountType::ASSET && ((bool) ($account->is_money ?? false) || in_array($key, [SystemAccount::BANK, SystemAccount::CARD, SystemAccount::MOBILE, SystemAccount::CASH_TRANSFERS], true))) {
            return 'Bank Accounts';
        }

        return match (true) {
            $key === SystemAccount::RECEIVABLES => 'Sundry Debtors',
            $key === SystemAccount::PAYABLES => 'Sundry Creditors',
            in_array($key, [SystemAccount::VAT_INPUT, SystemAccount::VAT_OUTPUT], true) => 'Duties & Taxes',
            $key === SystemAccount::INVENTORY => 'Stock-in-Hand',
            $account->type === AccountType::INCOME => in_array($key, [SystemAccount::SALES, SystemAccount::SALES_RETURNS], true) ? 'Sales Accounts' : 'Indirect Incomes',
            $account->type === AccountType::EXPENSE => $key === SystemAccount::COGS ? 'Purchase Accounts' : 'Indirect Expenses',
            $account->type === AccountType::EQUITY => 'Capital Account',
            $account->type === AccountType::LIABILITY => 'Current Liabilities',
            default => 'Current Assets',
        };
    }

    /**
     * @param  resource  $handle
     * @param  list<string>|null  $branchIds
     */
    private function tally($handle, string $organizationId, ?array $branchIds, string $from, string $to): int
    {
        // Ledger names are unique in Tally: an account sharing its name with another gets its code.
        $accounts = DB::table('accounts as a')->where('a.organization_id', $organizationId)
            ->whereIn('a.id', $this->scoped($organizationId, $branchIds, $from, $to)->select('l.account_id'))
            ->orderBy('a.code')->get(['a.id', 'a.code', 'a.name', 'a.type', 'a.system_key', 'a.is_money']);
        $names = array_count_values(array_map(fn ($a) => mb_strtolower($a->name), $accounts->all()));
        $ledger = [];
        foreach ($accounts as $account) {
            $ledger[$account->id] = $names[mb_strtolower($account->name)] > 1 ? "{$account->name} ({$account->code})" : $account->name;
        }

        $xml = new XMLWriter;
        $xml->openMemory();
        $xml->setIndent(true);
        $xml->startDocument('1.0', 'UTF-8');
        $xml->startElement('ENVELOPE');
        $xml->startElement('HEADER');
        $xml->writeElement('TALLYREQUEST', 'Import Data');
        $xml->endElement();
        $xml->startElement('BODY');
        $xml->startElement('IMPORTDATA');
        $xml->startElement('REQUESTDESC');
        $xml->writeElement('REPORTNAME', 'Vouchers');
        $xml->endElement();
        $xml->startElement('REQUESTDATA');

        foreach ($accounts as $account) {
            $xml->startElement('TALLYMESSAGE');
            $xml->startElement('LEDGER');
            $xml->writeAttribute('NAME', $ledger[$account->id]);
            $xml->writeAttribute('ACTION', 'Create');
            $xml->writeElement('NAME', $ledger[$account->id]);
            $xml->writeElement('PARENT', self::tallyGroup($account));
            $xml->endElement();
            $xml->endElement();
        }
        fwrite($handle, $xml->flush());

        $count = 0;
        $open = null;
        foreach ($this->lines($organizationId, $branchIds, $from, $to) as $line) {
            if ($open !== $line->journal_id) {
                if ($open !== null) {
                    $xml->endElement(); // VOUCHER
                    $xml->endElement(); // TALLYMESSAGE
                    fwrite($handle, $xml->flush());
                }
                $open = $line->journal_id;
                $xml->startElement('TALLYMESSAGE');
                $xml->startElement('VOUCHER');
                $xml->writeAttribute('VCHTYPE', 'Journal');
                $xml->writeAttribute('ACTION', 'Create');
                $xml->writeElement('DATE', str_replace('-', '', substr((string) $line->date, 0, 10)));
                $xml->writeElement('VOUCHERTYPENAME', 'Journal');
                $xml->writeElement('VOUCHERNUMBER', $line->number);
                $xml->writeElement('NARRATION', $line->memo);
            }
            $isDebit = ! Decimal::isZero((string) $line->debit);
            $xml->startElement('ALLLEDGERENTRIES.LIST');
            $xml->writeElement('LEDGERNAME', $ledger[$line->account_id]);
            $xml->writeElement('ISDEEMEDPOSITIVE', $isDebit ? 'Yes' : 'No');
            $xml->writeElement('AMOUNT', $isDebit ? '-'.$line->debit : (string) $line->credit);
            $xml->endElement();
            $count++;
        }
        if ($open !== null) {
            $xml->endElement();
            $xml->endElement();
        }

        $xml->endElement(); // REQUESTDATA
        $xml->endElement(); // IMPORTDATA
        $xml->endElement(); // BODY
        $xml->endElement(); // ENVELOPE
        $xml->endDocument();
        fwrite($handle, $xml->flush());

        return $count;
    }

    /**
     * @param  resource  $handle
     * @param  list<string>|null  $branchIds
     */
    private function quickbooks($handle, string $organizationId, ?array $branchIds, string $from, string $to): int
    {
        fwrite($handle, CsvExportWriter::BOM);
        fwrite($handle, CsvExportWriter::line(['Journal No', 'Journal Date', 'Account', 'Debits', 'Credits', 'Description', 'Name']));
        $count = 0;
        foreach ($this->lines($organizationId, $branchIds, $from, $to) as $line) {
            $date = substr((string) $line->date, 0, 10);
            fwrite($handle, CsvExportWriter::line([
                $line->number,
                substr($date, 8, 2).'/'.substr($date, 5, 2).'/'.substr($date, 0, 4),
                CsvExportWriter::guard("{$line->account_code} {$line->account_name}"),
                Decimal::isZero((string) $line->debit) ? '' : (string) $line->debit,
                Decimal::isZero((string) $line->credit) ? '' : (string) $line->credit,
                CsvExportWriter::guard((string) ($line->description ?? $line->memo)),
                CsvExportWriter::guard((string) ($line->party ?? '')),
            ]));
            $count++;
        }

        return $count;
    }

    /**
     * @param  resource  $handle
     * @param  list<string>|null  $branchIds
     */
    private function csv($handle, string $organizationId, ?array $branchIds, string $from, string $to): int
    {
        fwrite($handle, CsvExportWriter::BOM);
        fwrite($handle, CsvExportWriter::line(['Date', 'Journal number', 'Kind', 'Source type', 'Source number', 'Account code', 'Account name', 'Branch', 'Party', 'Debit', 'Credit', 'Memo']));
        $count = 0;
        foreach ($this->lines($organizationId, $branchIds, $from, $to) as $line) {
            fwrite($handle, CsvExportWriter::line([
                substr((string) $line->date, 0, 10),
                $line->number,
                $line->kind,
                (string) ($line->source_type ?? ''),
                CsvExportWriter::guard((string) ($line->source_number ?? '')),
                CsvExportWriter::guard($line->account_code),
                CsvExportWriter::guard($line->account_name),
                CsvExportWriter::guard((string) ($line->branch ?? '')),
                CsvExportWriter::guard((string) ($line->party ?? '')),
                (string) $line->debit,
                (string) $line->credit,
                CsvExportWriter::guard(trim($line->memo.($line->description !== null && $line->description !== '' ? ' — '.$line->description : ''))),
            ]));
            $count++;
        }

        return $count;
    }

    /**
     * The journal lines of the range, by date, journal number and position — read one day at a
     * time (H2a: bounded memory; the earlier 1 000-line OFFSET pages re-joined and re-sorted the
     * whole range for every page, 61 queries and 3 s for a busy week).
     *
     * @param  list<string>|null  $branchIds
     * @return iterable<object>
     */
    private function lines(string $organizationId, ?array $branchIds, string $from, string $to): iterable
    {
        for ($day = CarbonImmutable::createFromFormat('!Y-m-d', $from); $day->toDateString() <= $to; $day = $day->addDay()) {
            yield from $this->day($organizationId, $branchIds, $day->toDateString())->all();
        }
    }

    /**
     * @param  list<string>|null  $branchIds
     * @return Collection<int, object>
     */
    private function day(string $organizationId, ?array $branchIds, string $date): Collection
    {
        return $this->scoped($organizationId, $branchIds, $date, $date)
            ->join('accounts as a', 'a.id', '=', 'l.account_id')
            ->leftJoin('branches as b', 'b.id', '=', 'l.branch_id')
            ->leftJoin('customers as c', fn (JoinClause $j) => $j->on('c.id', '=', 'l.party_id')->where('l.party_type', '=', 'customer'))
            ->leftJoin('suppliers as s', fn (JoinClause $j) => $j->on('s.id', '=', 'l.party_id')->where('l.party_type', '=', 'supplier'))
            ->orderBy('j.number')->orderBy('l.position')
            ->select([
                'j.id as journal_id', 'j.date', 'j.number', 'j.kind', 'j.memo', 'j.source_type', 'j.source_number',
                'l.account_id', 'a.code as account_code', 'a.name as account_name', 'b.name as branch',
                'l.debit', 'l.credit', 'l.description',
            ])
            ->selectRaw('coalesce(c.name, s.name) as party')
            ->get();
    }

    /**
     * @param  list<string>|null  $branchIds
     */
    private function scoped(string $organizationId, ?array $branchIds, string $from, string $to): Builder
    {
        return DB::table('journal_lines as l')->join('journals as j', 'j.id', '=', 'l.journal_id')
            ->where('l.organization_id', $organizationId)
            ->where('j.organization_id', $organizationId)
            ->when($branchIds !== null, fn (Builder $q) => $q->whereIn('j.branch_id', $branchIds))
            ->whereBetween('j.date', [$from, $to]);
    }
}
