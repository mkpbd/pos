<?php

namespace App\Modules\Reports\Tests\Feature;

use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\Hr\Tests\Concerns\InteractsWithHr;
use App\Modules\Purchasing\Tests\Concerns\BuildsProcurement;
use App\Modules\Reports\Tests\Concerns\BuildsReportData;
use App\Modules\Users\Infrastructure\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * OPS1: the costs that are not entered as expenses — payroll, lost stock and till differences —
 * are in the profit and loss report, and its net profit equals the one in the books.
 */
class ProfitAndLossCostsTest extends TestCase
{
    use BuildsProcurement, BuildsReportData, InteractsWithHr, ReadsJournals, RefreshDatabase;

    private const NOVEMBER = ['date_from' => '2026-11-01', 'date_to' => '2026-11-30'];

    private User $admin;

    private object $org;

    private object $branch;

    private string $store;

    private object $juice;

    protected function setUp(): void
    {
        parent::setUp();

        $this->travelTo(CarbonImmutable::parse('2026-11-10 10:00', 'Asia/Dhaka'));
        ['admin' => $this->admin, 'org' => $this->org, 'branch' => $this->branch, 'store' => $this->store, 'variant' => $this->juice] = $this->procurementWorld();
        $this->postFrom($this->org);
        $this->actingAsUser($this->admin);
    }

    /**
     * @return array<string, array<string, mixed>>
     */
    private function lines(array $params = self::NOVEMBER): array
    {
        return collect($this->getJson('/api/v1/reports/profit_and_loss?'.http_build_query($params))->assertOk()->json('data'))->keyBy('key')->all();
    }

    private function ledgerProfit(array $params = self::NOVEMBER): string
    {
        return collect($this->getJson('/api/v1/reports/ledger_pnl?'.http_build_query($params))->assertOk()->json('data'))->firstWhere('key', 'net_profit')['amount'];
    }

    /**
     * An approved salary run of 15,000 for November; returns its id.
     */
    private function payroll(string $period = '2026-11'): string
    {
        $employee = $this->hireEmployee($this->branch->id);
        $this->postJson("/api/v1/hr/employees/{$employee['id']}/salary", ['effective_from' => '2025-01-01', 'basic' => '10000', 'house_rent' => '5000'])->assertCreated();
        $run = $this->postJson('/api/v1/hr/payroll-runs', ['branch_id' => $this->branch->id, 'kind' => 'salary', 'period' => $period])->assertCreated()->json('data.id');
        $this->postJson("/api/v1/hr/payroll-runs/{$run}/approve")->assertOk();

        return $run;
    }

    public function test_salaries_lost_stock_and_till_differences_lower_the_profit_as_in_the_books(): void
    {
        $this->adjust($this->store, 'opening', ['variant_id' => $this->juice->id, 'quantity' => '100', 'unit_cost' => '40']);
        $this->adjust($this->store, 'damage', ['variant_id' => $this->juice->id, 'quantity' => '-3']);
        $this->adjust($this->store, 'correction', ['variant_id' => $this->juice->id, 'quantity' => '1', 'unit_cost' => '40']);
        $this->till('-25.50');
        $this->till('5.50');
        $this->travelTo(CarbonImmutable::parse('2026-12-05 10:00', 'Asia/Dhaka'));
        $run = $this->payroll();
        $this->artisan('accounting:post')->assertSuccessful();

        $lines = $this->lines();

        $this->assertSame(['payroll', 'stock_losses', 'till_differences', 'total_expenses'],
            array_keys(array_filter($lines, fn (array $line) => $line['section'] === 'expenses')));
        $this->assertSame(['-15000.00', '-80.00', '-20.00', '-15100.00', '-15100.00'],
            array_map(fn (string $key) => $lines[$key]['amount'], ['payroll', 'stock_losses', 'till_differences', 'total_expenses', 'net_profit']));
        $this->assertSame(1, $lines['payroll']['level']);
        $this->assertSame($this->ledgerProfit(), $lines['net_profit']['amount']);

        // A cancelled run costs nothing.
        $this->postJson("/api/v1/hr/payroll-runs/{$run}/cancel")->assertOk();
        $this->assertArrayNotHasKey('payroll', $this->lines());
    }

    public function test_salaries_count_on_the_last_day_of_their_month(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-05 10:00', 'Asia/Dhaka'));
        $this->payroll();

        $this->assertArrayNotHasKey('payroll', $this->lines(['date_from' => '2026-11-01', 'date_to' => '2026-11-29']));
        $this->assertSame('-15000.00', $this->lines(['date_from' => '2026-11-30', 'date_to' => '2026-11-30'])['payroll']['amount']);
        $december = $this->lines(['date_from' => '2026-12-01', 'date_to' => '2026-12-30']);
        $this->assertSame(['0.00', '-15000.00'], [$december['payroll']['amount'], $december['payroll']['previous_amount']]);
    }

    public function test_whole_months_are_compared_with_whole_months(): void
    {
        $this->travelTo(CarbonImmutable::parse('2027-01-05 10:00', 'Asia/Dhaka'));
        foreach (['2026-10', '2026-11', '2026-12'] as $period) {
            $this->payroll($period);
        }
        $report = fn (string $from, string $to) => $this->getJson('/api/v1/reports/profit_and_loss?'.http_build_query(['date_from' => $from, 'date_to' => $to]))->assertOk();
        $previous = fn (TestResponse $response) => [...array_values($response->json('meta.previous_period')), collect($response->json('data'))->firstWhere('key', 'payroll')['previous_amount'] ?? null];

        // Somebody new starts every month: 15,000 in October, 30,000 in November. The 31 days before
        // December would hold both.
        $this->assertSame(['2026-11-01', '2026-11-30', '-30000.00'], $previous($report('2026-12-01', '2026-12-31')));
        $this->assertSame(['2026-09-01', '2026-10-31', '-15000.00'], $previous($report('2026-11-01', '2026-12-31')));
        $this->assertSame(['2025-01-01', '2025-12-31', '0.00'], $previous($report('2026-01-01', '2026-12-31')));
        // Any other period: as many days before it.
        $this->assertSame(['2026-11-21', '2026-11-30', '-30000.00'], $previous($report('2026-12-01', '2026-12-10')));
    }

    public function test_more_stock_found_than_lost_and_drafts_or_waiting_write_offs(): void
    {
        $this->adjust($this->store, 'opening', ['variant_id' => $this->juice->id, 'quantity' => '1000', 'unit_cost' => '40']);
        $this->assertArrayNotHasKey('stock_losses', $this->lines());

        $this->adjust($this->store, 'theft', ['variant_id' => $this->juice->id, 'quantity' => '-130'])->assertJsonPath('data.status', 'pending_approval');
        $this->adjust($this->store, 'correction', ['variant_id' => $this->juice->id, 'quantity' => '2', 'unit_cost' => '40']);

        $lines = $this->lines();
        $this->assertSame(['80.00', '80.00', '80.00'], [$lines['stock_losses']['amount'], $lines['total_expenses']['amount'], $lines['net_profit']['amount']]);
    }

    public function test_salaries_that_are_also_entered_as_an_expense_are_named(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-05 10:00', 'Asia/Dhaka'));
        $this->expense($this->org, $this->branch->id, 'কর্মচারীর বেতন', '15000', '2026-11-30');
        $this->expense($this->org, $this->branch->id, 'Sewage bill', '500', '2026-11-30');
        $this->expense($this->org, $this->branch->id, 'TDS and PF deposit', '900', '2026-11-30');
        $meta = fn () => $this->getJson('/api/v1/reports/profit_and_loss?'.http_build_query(self::NOVEMBER))->assertOk()->json('meta.salary_categories');

        $this->assertSame([], $meta(), 'no payroll, nothing twice');
        $this->payroll();
        $this->assertEqualsCanonicalizing(['কর্মচারীর বেতন', 'TDS and PF deposit'], $meta());
    }

    public function test_costs_stay_in_their_branch_and_organization(): void
    {
        $this->adjust($this->store, 'opening', ['variant_id' => $this->juice->id, 'quantity' => '100', 'unit_cost' => '40']);
        $this->adjust($this->store, 'damage', ['variant_id' => $this->juice->id, 'quantity' => '-3']);
        $this->till('-25.50');
        $this->travelTo(CarbonImmutable::parse('2026-12-05 10:00', 'Asia/Dhaka'));
        $this->payroll();
        $north = $this->createBranch($this->org, 'NORTH');

        $this->assertSame('0.00', $this->lines([...self::NOVEMBER, 'branch_id' => $north->id])['net_profit']['amount']);
        $this->assertSame('-15145.50', $this->lines([...self::NOVEMBER, 'branch_id' => $this->branch->id])['net_profit']['amount']);

        ['admin' => $other] = $this->provisionTenant('Beta');
        $this->actingAsUser($other);
        $this->assertSame('0.00', $this->lines()['net_profit']['amount']);
    }

    /**
     * A closed till session with a counting difference.
     */
    private function till(string $variance): void
    {
        $session = $this->openSession($this->admin, $this->branch->id);
        $this->postJson("/api/v1/register-sessions/{$session->id}/cash-movements", ['direction' => 'in', 'amount' => '100', 'reason' => 'Change'],
            ['Idempotency-Key' => (string) Str::uuid()])->assertSuccessful();
        $this->postJson("/api/v1/register-sessions/{$session->id}/close", ['counted_cash' => bcadd('100', $variance, 2)])->assertOk()->assertJsonPath('data.variance', $variance);
    }
}
