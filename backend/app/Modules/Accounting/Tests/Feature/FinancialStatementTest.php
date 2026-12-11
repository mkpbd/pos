<?php

namespace App\Modules\Accounting\Tests\Feature;

use App\Modules\Accounting\Application\Statements\BookListings;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Shared\Tests\Concerns\ReadsExports;
use App\Modules\Users\Domain\Roles\SystemRole;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * ACC3b: the statement of financial position and the profit and loss statement — statement
 * heads, the account tree, the comparison column, checks and the export. ACC3c: cash flow,
 * trial balance, general ledger and day book.
 */
class FinancialStatementTest extends TestCase
{
    use InteractsWithTenancy, ReadsExports, RefreshDatabase;

    private string $today;

    private string $fiscalStart;

    private string $lastYear;

    /** @var array<string, string> code => account id */
    private array $ids = [];

    protected function setUp(): void
    {
        parent::setUp();
        $today = CarbonImmutable::now('Asia/Dhaka')->startOfDay();
        $this->today = $today->toDateString();
        // Default fiscal year: July to June.
        $start = $today->setDate($today->year, 7, 1);
        $this->fiscalStart = ($start->greaterThan($today) ? $start->subYear() : $start)->toDateString();
        $this->lastYear = CarbonImmutable::parse($this->fiscalStart)->subDays(10)->toDateString();
    }

    private function journal(string $date, string $memo, array $lines): void
    {
        $this->postJson('/api/v1/accounting/journals', ['date' => $date, 'memo' => $memo, 'lines' => array_map(
            fn (array $l) => ['account_id' => $this->ids[$l[0]], ($l[1] > 0 ? 'debit' : 'credit') => (string) abs($l[1])],
            $lines,
        )], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated();
    }

    /** A shop with furniture (non-current, with a sub-account), last year's other income and this year's trading. */
    private function books(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $this->ids = collect($this->getJson('/api/v1/accounting/accounts')->json('data'))->pluck('id', 'code')->all();
        $this->ids['1600'] = $this->postJson('/api/v1/accounting/accounts', ['code' => '1600', 'name' => 'Furniture and fixtures', 'type' => 'asset', 'statement_group' => 'non_current_assets'])
            ->assertCreated()->assertJsonPath('data.effective_statement_group', 'non_current_assets')->json('data.id');
        $this->ids['1601'] = $this->postJson('/api/v1/accounting/accounts', ['code' => '1601', 'name' => 'Shelves', 'type' => 'asset', 'parent_id' => $this->ids['1600']])->json('data.id');

        $this->journal($this->lastYear, 'Capital', [['1010', 100000], ['3010', -100000]]);
        $this->journal($this->lastYear, 'Commission', [['1010', 2000], ['4090', -2000]]);
        $this->journal($this->today, 'Shelves', [['1601', 20000], ['1010', -20000]]);
        $this->journal($this->today, 'Counter sales', [['1010', 5000], ['4010', -5000]]);
        $this->journal($this->today, 'Cost of the goods', [['5010', 3000], ['1200', -3000]]);
        $this->journal($this->today, 'Rent', [['6010', 1000], ['1010', -1000]]);
    }

    /**
     * @return array<string, array{kind: string, amount: ?string, compare: ?string, change: ?string, percent: ?string, depth: int}>
     */
    private function rows(TestResponse $response): array
    {
        return collect($response->assertOk()->json('data.rows'))->mapWithKeys(fn (array $r) => [
            $r['account'] !== null ? $r['account']['code'] : $r['key'] => ['kind' => $r['kind'], 'amount' => $r['amount'], 'compare' => $r['compare_amount'], 'change' => $r['change'], 'percent' => $r['change_percent'], 'depth' => $r['depth']],
        ])->all();
    }

    public function test_financial_position_groups_heads_rolls_up_sub_accounts_and_compares(): void
    {
        $this->books();
        $before = CarbonImmutable::parse($this->fiscalStart)->subDay()->toDateString();
        $response = $this->getJson("/api/v1/accounting/statements/financial_position?as_of={$this->today}&compare=custom&compare_as_of={$before}");
        $rows = $this->rows($response);

        $this->assertSame(['as_of' => $this->today], $response->json('data.period'));
        $this->assertSame(['as_of' => $before], $response->json('data.compare'));
        $this->assertSame([
            'section:assets',
            'head:non_current_assets', '1600', '1601', 'head_total:non_current_assets',
            'head:current_assets', '1010', '1200', 'head_total:current_assets',
            'total_assets',
            'section:equity_and_liabilities',
            'head:equity', '3010', 'line:earlier_profit', 'line:current_year_profit', 'head_total:equity',
            'total_liabilities',
            'total_equity_and_liabilities',
        ], array_map('strval', array_keys($rows)));

        $this->assertSame(['kind' => 'account', 'amount' => '20000.00', 'compare' => '0.00', 'change' => '20000.00', 'percent' => null, 'depth' => 0], $rows['1600']);
        $this->assertSame(1, $rows['1601']['depth']);
        // 100 000 + 2 000 − 20 000 + 5 000 − 1 000; a year-end ago 102 000.
        $this->assertSame(['kind' => 'account', 'amount' => '86000.00', 'compare' => '102000.00', 'change' => '-16000.00', 'percent' => '-15.7', 'depth' => 0], $rows['1010']);
        $this->assertSame('83000.00', $rows['head:current_assets']['amount']);
        $this->assertSame('103000.00', $rows['total_assets']['amount']);
        $this->assertSame('102000.00', $rows['total_assets']['compare']);
        // Last year's commission is earlier profit today, and that year's own profit a year-end ago.
        $this->assertSame(['2000.00', '0.00'], [$rows['line:earlier_profit']['amount'], $rows['line:earlier_profit']['compare']]);
        $this->assertSame(['1000.00', '2000.00'], [$rows['line:current_year_profit']['amount'], $rows['line:current_year_profit']['compare']]);
        $this->assertSame('103000.00', $rows['total_equity_and_liabilities']['amount']);
        $this->assertSame('0.00', $rows['total_liabilities']['amount']);

        $checks = collect($response->json('data.checks'))->keyBy('key');
        $this->assertTrue($checks['balanced']['ok']);
        $this->assertFalse($checks['wrong_side']['ok'], 'inventory went below zero');
        $this->assertSame(['1200', '-3000.00'], [$checks['wrong_side']['accounts'][0]['code'], $checks['wrong_side']['accounts'][0]['amount']]);
        $this->assertTrue($checks['suspense']['ok']);
        $this->assertTrue($checks['unposted']['ok']);
        $this->assertSame('Acme Retail', $response->json('data.organization.name'));

        // Without a comparison the comparison fields are null.
        $plain = $this->rows($this->getJson('/api/v1/accounting/statements/financial_position'));
        $this->assertSame(['86000.00', null, null], [$plain['1010']['amount'], $plain['1010']['compare'], $plain['1010']['change']]);
    }

    public function test_profit_and_loss_steps_from_revenue_to_net_profit(): void
    {
        $this->books();
        $lastFrom = CarbonImmutable::parse($this->fiscalStart)->subYear()->toDateString();
        $lastTo = CarbonImmutable::parse($this->fiscalStart)->subDay()->toDateString();
        $rows = $this->rows($this->getJson("/api/v1/accounting/statements/profit_and_loss?compare=custom&compare_from={$lastFrom}&compare_to={$lastTo}"));

        $this->assertSame([
            'head:revenue', '4010', 'head_total:revenue',
            'head:cost_of_sales', '5010', 'head_total:cost_of_sales',
            'gross_profit',
            'head:operating_expenses', '6010', 'head_total:operating_expenses',
            'operating_profit',
            'head:other_income', '4090', 'head_total:other_income',
            'net_profit',
        ], array_map('strval', array_keys($rows)));
        $this->assertSame(['2000.00', '0.00'], [$rows['gross_profit']['amount'], $rows['gross_profit']['compare']]);
        $this->assertSame(['1000.00', '0.00'], [$rows['operating_profit']['amount'], $rows['operating_profit']['compare']]);
        $this->assertSame(['1000.00', '2000.00', '-1000.00', '-50.0'], [$rows['net_profit']['amount'], $rows['net_profit']['compare'], $rows['net_profit']['change'], $rows['net_profit']['percent']]);

        // The default period is the fiscal year so far; previous period = the same number of days before it.
        $response = $this->getJson('/api/v1/accounting/statements/profit_and_loss?compare=previous_period')->assertOk();
        $this->assertSame(['date_from' => $this->fiscalStart, 'date_to' => $this->today], $response->json('data.period'));
        $this->assertSame(CarbonImmutable::parse($this->fiscalStart)->subDay()->toDateString(), $response->json('data.compare.date_to'));
    }

    public function test_statement_groups_follow_the_account_type_and_the_top_level_account(): void
    {
        $this->books();
        $this->patchJson("/api/v1/accounting/accounts/{$this->ids['1600']}", ['statement_group' => 'revenue'])
            ->assertStatus(422)->assertJsonValidationErrors('statement_group', 'error.details');
        $tree = collect($this->getJson('/api/v1/accounting/accounts')->json('data'))->keyBy('code');
        $this->assertSame('cost_of_sales', $tree['5010']['effective_statement_group']);
        $this->assertSame('current_assets', $tree['1010']['effective_statement_group']);

        // Moving furniture to current assets takes its sub-account along.
        $this->patchJson("/api/v1/accounting/accounts/{$this->ids['1600']}", ['statement_group' => null])->assertOk()
            ->assertJsonPath('data.effective_statement_group', 'current_assets');
        $keys = array_map('strval', array_keys($this->rows($this->getJson('/api/v1/accounting/statements/financial_position'))));
        $this->assertNotContains('head:non_current_assets', $keys);
        $this->assertSame(['head:current_assets', '1010', '1200', '1600', '1601'], array_slice($keys, 1, 5));
    }

    public function test_export_follows_the_view_level_and_branch_scope_applies(): void
    {
        $this->books();
        $summary = $this->csvRows($this->get('/api/v1/accounting/statements/financial_position?export=csv&level=summary')->assertOk());
        $labels = array_map(fn (array $r) => trim($r[0]), array_slice($summary, 1));
        $this->assertContains('Non-current assets', $labels);
        $this->assertNotContains('1010 Cash in hand', $labels);
        $standard = $this->csvRows($this->get('/api/v1/accounting/statements/financial_position?export=csv&level=standard')->assertOk());
        $labels = array_map(fn (array $r) => trim($r[0]), $standard);
        $this->assertContains('1010 Cash in hand', $labels);
        $this->assertContains('Total current assets', $labels);
        $this->assertNotContains('1601 Shelves', $labels, 'sub-accounts only in the detailed view');
        $this->get('/api/v1/accounting/statements/profit_and_loss?export=xlsx&level=detailed')->assertOk();
        $this->get('/api/v1/accounting/statements/financial_position?export=pdf&level=summary')->assertOk();
        $this->getJson('/api/v1/accounting/statements/balance_sheet')->assertNotFound();
        $this->getJson('/api/v1/accounting/statements/profit_and_loss?date_from=2026-02-01&date_to=2026-01-01')->assertStatus(422);
    }

    public function test_cash_flow_explains_the_change_in_money_accounts(): void
    {
        $this->books();
        $url = "/api/v1/accounting/statements/cash_flow?date_from={$this->fiscalStart}&date_to={$this->today}&compare=custom&compare_from={$this->lastYear}&compare_to={$this->lastYear}";
        $rows = $this->rows($this->getJson($url));

        $this->assertSame(['1000.00', '2000.00'], [$rows['net_profit']['amount'], $rows['net_profit']['compare']]);
        // Stock sold: its credit is cash kept in the business.
        $this->assertSame('3000.00', $rows['1200']['amount']);
        $this->assertSame('4000.00', $rows['net_cash_operating']['amount']);
        $this->assertSame(['-20000.00', 1], [$rows['1600']['amount'], $rows['1601']['depth']]);
        $this->assertSame('-20000.00', $rows['net_cash_investing']['amount']);
        $this->assertSame(['0.00', '100000.00'], [$rows['net_cash_financing']['amount'], $rows['net_cash_financing']['compare']]);
        $this->assertSame(['-16000.00', '102000.00'], [$rows['net_change_in_cash']['amount'], $rows['net_change_in_cash']['compare']]);
        $this->assertSame(['102000.00', '0.00'], [$rows['opening_cash']['amount'], $rows['opening_cash']['compare']]);
        $this->assertSame(['86000.00', '102000.00'], [$rows['closing_cash']['amount'], $rows['closing_cash']['compare']]);
        $this->assertArrayNotHasKey('1010', $rows, 'money accounts are the cash, not a movement');
        $this->assertArrayNotHasKey('4010', $rows, 'income and expenses come in as the net profit');
        $this->assertTrue(collect($this->getJson($url)->json('data.checks'))->firstWhere('key', 'balanced')['ok']);
    }

    public function test_trial_balance_shows_opening_period_and_closing_columns(): void
    {
        $this->books();
        $response = $this->getJson("/api/v1/accounting/statements/trial_balance?date_from={$this->fiscalStart}&date_to={$this->today}")->assertOk();
        $rows = collect($response->json('data.rows'))->keyBy(fn (array $r) => $r['account'] !== null ? (string) $r['account']['code'] : $r['key']);
        $cols = fn (string $key) => array_map(fn (string $c) => $rows[$key][$c], ['opening_debit', 'opening_credit', 'debit', 'credit', 'closing_debit', 'closing_credit']);

        $this->assertSame(['102000.00', '0.00', '5000.00', '21000.00', '86000.00', '0.00'], $cols('1010'));
        $this->assertSame(['0.00', '0.00', '0.00', '3000.00', '0.00', '3000.00'], $cols('1200'));
        $this->assertSame(['0.00', '0.00', '20000.00', '0.00', '20000.00', '0.00'], $cols('1600'));
        $this->assertSame(1, $rows['1601']['depth']);
        $this->assertSame(['0.00', '100000.00', '0.00', '0.00', '0.00', '100000.00'], $cols('3010'));
        $this->assertSame(['102000.00', '0.00', '25000.00', '24000.00', '106000.00', '3000.00'], $cols('head:assets'));
        $this->assertSame(['102000.00', '102000.00', '29000.00', '29000.00', '110000.00', '110000.00'], $cols('total'));
        $this->assertSame(['head:assets', 'head:equity', 'head:income', 'head:expenses'], $rows->filter(fn ($r) => $r['kind'] === 'head')->keys()->all());
        $this->assertTrue(collect($response->json('data.checks'))->firstWhere('key', 'balanced')['ok']);

        $summary = $this->csvRows($this->get("/api/v1/accounting/statements/trial_balance?date_from={$this->fiscalStart}&export=csv&level=summary")->assertOk());
        $labels = array_map(fn (array $r) => trim($r[0]), $summary);
        $this->assertContains('Assets', $labels);
        $this->assertContains('Total', $labels);
        $this->assertNotContains('1010 Cash in hand', $labels);
    }

    public function test_general_ledger_and_day_book_list_the_lines(): void
    {
        $this->books();
        $ledger = $this->getJson("/api/v1/accounting/statements/general_ledger?date_from={$this->fiscalStart}&date_to={$this->today}")->assertOk();
        $accounts = collect($ledger->json('data.accounts'))->keyBy('account.code');
        $this->assertSame(['1010', '1200', '1601', '3010', '4010', '4090', '5010', '6010'], $accounts->keys()->map(fn ($k) => (string) $k)->all());
        $cash = $accounts['1010'];
        $this->assertSame(['102000.00', '86000.00', '5000.00', '21000.00'], [$cash['opening_balance'], $cash['closing_balance'], $cash['total_debit'], $cash['total_credit']]);
        $this->assertCount(3, $cash['lines']);
        $this->assertSame('82000.00', $cash['lines'][0]['balance'], 'running balance (shelves first, by journal number)');
        $this->assertSame([], $accounts['3010']['lines'], 'listed for its balance');
        $this->assertSame(['29000.00', '29000.00'], [$ledger->json('data.total_debit'), $ledger->json('data.total_credit')]);

        $furniture = $this->getJson("/api/v1/accounting/statements/general_ledger?date_from={$this->fiscalStart}&account_id={$this->ids['1600']}")->assertOk();
        $this->assertSame(['1601'], collect($furniture->json('data.accounts'))->pluck('account.code')->map(fn ($c) => (string) $c)->all(), 'with sub-accounts');
        $this->getJson('/api/v1/accounting/statements/general_ledger?account_id='.Str::uuid())->assertStatus(422);

        $book = $this->getJson("/api/v1/accounting/statements/day_book?date_from={$this->today}&date_to={$this->today}")->assertOk();
        $journals = $book->json('data.journals');
        $this->assertSame(['Shelves', 'Counter sales', 'Cost of the goods', 'Rent'], array_column($journals, 'memo'));
        $this->assertSame(['1601', '1010'], array_map(fn ($l) => (string) $l['account']['code'], $journals[0]['lines']));
        $this->assertSame('20000.00', $journals[0]['total']);
        $this->assertSame(['29000.00', '29000.00'], [$book->json('data.total_debit'), $book->json('data.total_credit')]);
        $this->assertSame($this->today, $this->getJson('/api/v1/accounting/statements/day_book')->assertOk()->json('data.period.date_from'), 'today by default');

        $csv = $this->csvRows($this->get("/api/v1/accounting/statements/day_book?date_from={$this->today}&export=csv")->assertOk());
        $this->assertContains('Counter sales', array_map(fn (array $r) => $r[3] ?? '', $csv));
        $this->get("/api/v1/accounting/statements/general_ledger?date_from={$this->fiscalStart}&export=xlsx")->assertOk();

        // Over the line limit the listing is refused (screen limit 5,000).
        $org = $this->getJson('/api/v1/auth/me')->json('data.organization.id');
        try {
            app(BookListings::class)->dayBook($org, null, $this->today, $this->today, 3);
            $this->fail('expected STATEMENT_TOO_LARGE');
        } catch (BusinessRuleViolation $e) {
            $this->assertSame(['STATEMENT_TOO_LARGE', 8], [$e->errorCode, $e->details['lines']]);
        }
    }

    public function test_only_accounting_viewers_of_their_branches_see_statements(): void
    {
        ['organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $other = $this->createBranch($org, 'NORTH');

        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]));
        $this->getJson('/api/v1/accounting/statements/financial_position')->assertForbidden();
        $this->getJson('/api/v1/accounting/statements/day_book')->assertForbidden();

        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Accountant, [$branch->id]));
        $this->getJson("/api/v1/accounting/statements/financial_position?branch_id={$branch->id}")->assertOk();
        $this->getJson("/api/v1/accounting/statements/financial_position?branch_id={$other->id}")->assertForbidden();
    }
}
