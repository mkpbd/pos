<?php

namespace App\Modules\Accounting\Tests\Feature;

use App\Modules\Accounting\Infrastructure\Models\Account;
use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Shared\Tests\Concerns\ReadsExports;
use App\Modules\Users\Domain\Roles\SystemRole;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use SimpleXMLElement;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Tests\TestCase;

/**
 * ACC2 §2–§3: the period lock (manual journals refused, automatic journals moved to the first
 * open day) and the Tally / QuickBooks / CSV export of the books.
 */
class PeriodLockAndExportTest extends TestCase
{
    use InteractsWithTenancy, ReadsExports, ReadsJournals, RefreshDatabase;

    public function test_manual_opening_and_reversal_journals_are_refused_in_a_locked_period_until_unlocked(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $ids = $this->accountIds();
        $day = fn (int $daysAgo) => CarbonImmutable::now('Asia/Dhaka')->subDays($daysAgo)->toDateString();
        $lines = [['account_id' => $ids['1010'], 'debit' => '50'], ['account_id' => $ids['4090'], 'credit' => '50']];
        $old = $this->manual(['date' => $day(20), 'memo' => 'Before the lock', 'lines' => $lines])->assertCreated()->json('data.id');

        $this->getJson('/api/v1/accounting/settings')->assertJsonPath('data.locked_through', null);
        $this->patchJson('/api/v1/accounting/settings', ['locked_through' => $day(10)])->assertOk()->assertJsonPath('data.locked_through', $day(10));

        // Manual, opening and user reversal journals dated on or before the lock are refused.
        $this->manual(['date' => $day(10), 'memo' => 'Locked', 'lines' => $lines])
            ->assertStatus(422)->assertJsonPath('error.code', 'PERIOD_LOCKED')->assertJsonPath('error.details.locked_through', $day(10));
        $this->manual(['date' => $day(9), 'memo' => 'Open', 'lines' => $lines])->assertCreated()->assertJsonPath('data.document_date', null);
        $this->postJson('/api/v1/accounting/opening-balances', ['date' => $day(30), 'lines' => [['account_id' => $ids['1040'], 'debit' => '100']]], $this->key())
            ->assertStatus(422)->assertJsonPath('error.code', 'PERIOD_LOCKED');
        $this->postJson("/api/v1/accounting/journals/{$old}/reverse", ['date' => $day(15)], $this->key())->assertStatus(422)->assertJsonPath('error.code', 'PERIOD_LOCKED');
        $this->postJson("/api/v1/accounting/journals/{$old}/reverse", ['date' => $day(5)], $this->key())->assertCreated();
        $this->assertSame(0, DB::table('journals')->where('memo', 'Locked')->count());

        // Validation: a real day, not in the future; only accounting.manage changes it.
        $this->patchJson('/api/v1/accounting/settings', ['locked_through' => CarbonImmutable::now('Asia/Dhaka')->addDays(2)->toDateString()])
            ->assertStatus(422)->assertJsonValidationErrors('locked_through', 'error.details');
        $this->patchJson('/api/v1/accounting/settings', ['locked_through' => '10/11/2026'])->assertStatus(422)->assertJsonValidationErrors('locked_through', 'error.details');
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::BranchManager, [$branch->id]));
        $this->getJson('/api/v1/accounting/settings')->assertOk()->assertJsonPath('data.locked_through', $day(10));
        $this->patchJson('/api/v1/accounting/settings', ['locked_through' => null])->assertForbidden();

        // Unlocking (moving the lock back, then clearing it) is allowed and audited with old and new.
        $this->actingAsUser($admin);
        $this->patchJson('/api/v1/accounting/settings', ['locked_through' => $day(25)])->assertOk()->assertJsonPath('data.locked_through', $day(25));
        $this->manual(['date' => $day(10), 'memo' => 'Unlocked', 'lines' => $lines])->assertCreated();
        $this->manual(['date' => $day(25), 'memo' => 'Still locked', 'lines' => $lines])->assertStatus(422);
        $this->patchJson('/api/v1/accounting/settings', ['locked_through' => null])->assertOk()->assertJsonPath('data.locked_through', null);
        $this->manual(['date' => $day(25), 'memo' => 'Open again', 'lines' => $lines])->assertCreated();

        $audits = DB::table('audit_logs')->where('organization_id', $org->id)->where('action', 'accounting.settings_updated')->orderBy('created_at')->get();
        $changes = $audits->map(fn ($a) => [json_decode($a->old_values, true)['locked_through'], json_decode($a->new_values, true)['locked_through']])->all();
        $this->assertSame([[null, $day(10)], [$day(10), $day(25)], [$day(25), null]], $changes);
    }

    public function test_automatic_journals_of_back_dated_documents_move_to_the_first_open_day(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $this->actingAsUser($admin);
        $ids = $this->accountIds();
        $day = fn (int $daysAgo) => CarbonImmutable::now('Asia/Dhaka')->subDays($daysAgo)->toDateString();
        $this->manual(['date' => $day(20), 'memo' => 'Capital', 'lines' => [['account_id' => $ids['1040'], 'debit' => '5000'], ['account_id' => $ids['3010'], 'credit' => '5000']]])->assertCreated();
        $this->patchJson('/api/v1/accounting/settings', ['locked_through' => $day(5)])->assertOk();

        $asOfLock = fn () => [
            $this->getJson('/api/v1/reports/trial_balance?as_of='.$day(5))->assertOk()->json(),
            $this->getJson('/api/v1/reports/balance_sheet?as_of='.$day(5))->assertOk()->json(),
        ];
        [$trialBefore, $sheetBefore] = $asOfLock();

        $rent = $this->postJson('/api/v1/expense-categories', ['type' => 'expense', 'name' => 'Rent'])->assertCreated()->json('data');
        $expense = $this->postJson('/api/v1/expenses', [
            'type' => 'expense', 'expense_category_id' => $rent['id'], 'amount' => '1200', 'method' => 'bank_transfer',
            'branch_id' => $branch->id, 'occurred_on' => $day(12),
        ], $this->key())->assertCreated()->json('data');

        // Never refused: dated the first open day, the document's own day kept.
        $journal = $this->journal('expense', $expense['id']);
        $this->assertNotNull($journal);
        $this->assertSame($day(4), substr((string) $journal->date, 0, 10));
        $this->assertSame($day(12), substr((string) $journal->document_date, 0, 10));
        $this->assertStringEndsWith(' (document date '.$day(12).')', $journal->memo);
        $this->assertSame(['dr expense_category:'.$rent['id'].' 1200.00', 'cr bank 1200.00'], $this->journalLines('expense', $expense['id'], branchId: $branch->id));
        $this->getJson("/api/v1/accounting/journals/{$journal->id}")->assertOk()
            ->assertJsonPath('data.date', $day(4))->assertJsonPath('data.document_date', $day(12));

        // The automatic reversal of a source posted in the open period is not refused either.
        $this->postJson("/api/v1/expenses/{$expense['id']}/void", ['reason' => 'Twice'])->assertOk();
        $this->assertNotNull($this->journal('expense_void', $expense['id'], 'reversal'));

        // The books as of the lock date did not change; the next day has the expense (and its void).
        [$trialAfter, $sheetAfter] = $asOfLock();
        $this->assertSame($trialBefore['data'], $trialAfter['data']);
        $this->assertSame($trialBefore['meta']['totals'], $trialAfter['meta']['totals']);
        $this->assertSame($sheetBefore['meta']['summary'], $sheetAfter['meta']['summary']);
        $next = $this->getJson('/api/v1/reports/trial_balance?as_of='.$day(4))->assertJsonPath('meta.balanced', true);
        $this->assertCount(count($trialBefore['data']) + 1, $next->json('data'));
    }

    public function test_the_books_export_as_tally_xml_quickbooks_csv_and_generic_csv(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $main] = $this->provisionTenant();
        $other = $this->createBranch($org, 'B2');
        $this->actingAsUser($admin);
        $ids = $this->accountIds();
        $customer = $this->inTenant($org, fn () => Customer::query()->create(['code' => 'CUS-X1', 'name' => 'Rahim & Sons', 'email' => 'rahim@example.test']));
        $day = fn (int $daysAgo) => CarbonImmutable::now('Asia/Dhaka')->subDays($daysAgo)->toDateString();
        $this->manual(['date' => $day(3), 'memo' => 'Sale <credit> & "VAT"', 'branch_id' => $main->id, 'lines' => [
            ['account_id' => $ids['1100'], 'debit' => '1150.50', 'party' => ['type' => 'customer', 'id' => $customer->id], 'description' => '=HYPERLINK()'],
            ['account_id' => $ids['4010'], 'credit' => '1000.50'],
            ['account_id' => $ids['2100'], 'credit' => '150.00'],
        ]])->assertCreated();
        $this->manual(['date' => $day(5), 'memo' => 'Cash sale', 'branch_id' => $other->id, 'lines' => [
            ['account_id' => $ids['1010'], 'debit' => '40'], ['account_id' => $ids['4010'], 'credit' => '40'],
        ]])->assertCreated();
        $this->manual(['date' => $day(40), 'memo' => 'Out of range', 'lines' => [
            ['account_id' => $ids['1040'], 'debit' => '7'], ['account_id' => $ids['3010'], 'credit' => '7'],
        ]])->assertCreated();
        $range = 'date_from='.$day(10).'&date_to='.$day(0);

        // Tally: ledgers for the used accounts, then one voucher per journal by date.
        $xml = $this->xml($this->export("format=tally&{$range}")->assertOk()->assertHeader('X-Export-Rows', '5'));
        $this->assertSame('Import Data', (string) $xml->HEADER->TALLYREQUEST);
        $messages = $xml->BODY->IMPORTDATA->REQUESTDATA->TALLYMESSAGE;
        $ledgers = $vouchers = [];
        foreach ($messages as $message) {
            if (isset($message->LEDGER)) {
                $ledgers[(string) $message->LEDGER->NAME] = (string) $message->LEDGER->PARENT;
            } else {
                $vouchers[] = $message->VOUCHER;
            }
        }
        $names = Account::query()->whereIn('code', ['1010', '1100', '2100', '4010'])->pluck('name', 'code');
        $this->assertSame([
            $names['1010'] => 'Cash-in-Hand', $names['1100'] => 'Sundry Debtors', $names['2100'] => 'Duties & Taxes', $names['4010'] => 'Sales Accounts',
        ], $ledgers);
        $this->assertCount(2, $vouchers);
        $this->assertSame(['Journal', str_replace('-', '', $day(5)), 'Cash sale'], [(string) $vouchers[0]['VCHTYPE'], (string) $vouchers[0]->DATE, (string) $vouchers[0]->NARRATION]);
        $this->assertSame('Sale <credit> & "VAT"', (string) $vouchers[1]->NARRATION);
        $entries = [];
        foreach ($vouchers[1]->{'ALLLEDGERENTRIES.LIST'} as $entry) {
            $entries[] = [(string) $entry->LEDGERNAME, (string) $entry->ISDEEMEDPOSITIVE, (string) $entry->AMOUNT];
        }
        $this->assertSame([[$names['1100'], 'Yes', '-1150.50'], [$names['4010'], 'No', '1000.50'], [$names['2100'], 'No', '150.00']], $entries);
        $sum = '0.00';
        foreach ($vouchers as $voucher) {
            foreach ($voucher->{'ALLLEDGERENTRIES.LIST'} as $entry) {
                $sum = bcadd($sum, (string) $entry->AMOUNT, 2);
            }
        }
        $this->assertSame('0.00', $sum);

        // QuickBooks Online journal CSV.
        $rows = $this->csvRows($this->export("format=quickbooks&{$range}")->assertOk());
        $this->assertSame(['Journal No', 'Journal Date', 'Account', 'Debits', 'Credits', 'Description', 'Name'], $rows[0]);
        $this->assertCount(6, $rows);
        $date = CarbonImmutable::createFromFormat('!Y-m-d', $day(3))->format('d/m/Y');
        $this->assertSame([$date, '1100 '.$names['1100'], '1150.50', '', "'=HYPERLINK()", 'Rahim & Sons'], array_slice($rows[3], 1));
        $this->assertSame(['', '1000.50', 'Sale <credit> & "VAT"', ''], array_slice($rows[4], 3));
        $this->assertSame(['1190.50', '1190.50'], [
            array_reduce(array_slice($rows, 1), fn ($s, $r) => bcadd($s, $r[3] === '' ? '0' : $r[3], 2), '0'),
            array_reduce(array_slice($rows, 1), fn ($s, $r) => bcadd($s, $r[4] === '' ? '0' : $r[4], 2), '0'),
        ]);

        // Generic CSV; scoped to a branch.
        $rows = $this->csvRows($this->export("format=csv&{$range}&branch_id={$other->id}")->assertOk());
        $this->assertSame(['Date', 'Journal number', 'Kind', 'Source type', 'Source number', 'Account code', 'Account name', 'Branch', 'Party', 'Debit', 'Credit', 'Memo'], $rows[0]);
        $this->assertCount(3, $rows);
        $this->assertSame([$day(5), 'manual', '', '', '1010', $names['1010'], 'Branch B2', '', '40.00', '0.00', 'Cash sale'], [$rows[1][0], ...array_slice($rows[1], 2)]);

        // A manager of the main branch only exports its journals.
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::BranchManager, [$main->id]));
        $this->assertCount(4, $this->csvRows($this->export("format=csv&{$range}")->assertOk()));
        $this->export("format=csv&{$range}&branch_id={$other->id}")->assertForbidden();
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Cashier, [$main->id]));
        $this->export("format=csv&{$range}")->assertForbidden();

        // An empty range is a valid empty file; validation.
        $this->actingAsUser($admin);
        $empty = $this->xml($this->export('format=tally&date_from=2020-01-01&date_to=2020-01-31')->assertOk());
        $this->assertCount(0, $empty->BODY->IMPORTDATA->REQUESTDATA->children());
        $this->assertSame([['Journal No', 'Journal Date', 'Account', 'Debits', 'Credits', 'Description', 'Name']], $this->csvRows($this->export('format=quickbooks&date_from=2020-01-01&date_to=2020-01-31')));
        $this->export('format=xlsx')->assertStatus(422)->assertJsonValidationErrors('format', 'error.details');
        $this->export("format=csv&date_from={$day(1)}&date_to={$day(3)}")->assertStatus(422)->assertJsonValidationErrors('date_to', 'error.details');
        $this->assertDatabaseHas('audit_logs', ['organization_id' => $org->id, 'action' => 'export.created']);

        // Another organization exports none of it.
        ['admin' => $otherAdmin] = $this->provisionTenant('Other Shop');
        $this->actingAsUser($otherAdmin);
        $this->assertCount(1, $this->csvRows($this->export("format=csv&{$range}")->assertOk()));
    }

    public function test_the_books_export_has_its_own_row_limit(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $ids = $this->accountIds();
        $day = CarbonImmutable::now('Asia/Dhaka')->subDays(2)->toDateString();
        foreach (['10', '20'] as $amount) {
            $this->manual(['date' => $day, 'memo' => 'Sale', 'lines' => [['account_id' => $ids['1010'], 'debit' => $amount], ['account_id' => $ids['4010'], 'credit' => $amount]]])->assertCreated();
        }
        $range = "date_from={$day}&date_to={$day}";

        // H2b: the books stream a day at a time, so a month of a busy shop (~160 000 lines) fits.
        $this->assertSame(1000000, config('pos.exports.max_books_rows'));
        config(['exports.max_rows.csv' => 3, 'exports.max_rows.xlsx' => 3]);
        foreach (['tally', 'quickbooks', 'csv'] as $format) {
            $this->export("format={$format}&{$range}")->assertOk()->assertHeader('X-Export-Rows', '4');
        }
        // Other exports keep the general limit: the ledger has 2 lines + opening and closing rows.
        $this->get("/api/v1/accounting/ledger/{$ids['1010']}?{$range}&export=csv", ['Accept' => 'application/json'])->assertStatus(422)
            ->assertJsonPath('error.code', 'EXPORT_TOO_LARGE')->assertJsonPath('error.details.limit', 3);

        config(['pos.exports.max_books_rows' => 3]);
        $this->export("format=tally&{$range}")->assertStatus(422)->assertJsonPath('error.code', 'EXPORT_TOO_LARGE')
            ->assertJsonPath('error.details', ['limit' => 3, 'rows' => 4, 'format' => 'tally']);
    }

    /**
     * @return array<string, string> code => account id
     */
    private function accountIds(): array
    {
        $this->getJson('/api/v1/accounting/accounts')->assertOk();

        return Account::query()->pluck('id', 'code')->all();
    }

    private function manual(array $body): TestResponse
    {
        return $this->postJson('/api/v1/accounting/journals', $body, $this->key());
    }

    /** @return array<string, string> */
    private function key(): array
    {
        return ['Idempotency-Key' => (string) Str::uuid()];
    }

    private function export(string $query): TestResponse
    {
        return $this->get('/api/v1/accounting/export?'.$query, ['Accept' => 'application/json']);
    }

    private function xml(TestResponse $response): SimpleXMLElement
    {
        $this->assertInstanceOf(BinaryFileResponse::class, $response->baseResponse);
        $path = $response->baseResponse->getFile()->getPathname();
        $content = (string) file_get_contents($path);
        @unlink($path);
        $this->assertStringStartsWith('<?xml version="1.0" encoding="UTF-8"?>', $content);

        return new SimpleXMLElement($content);
    }
}
