<?php

namespace App\Modules\Hr\Tests\Feature;

use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Hr\Tests\Concerns\InteractsWithHr;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Shared\Tests\Concerns\ReadsExports;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Carbon\CarbonImmutable;
use Carbon\CarbonPeriod;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * HR2: salary structures, payroll runs (golden values from a month's attendance, draft edits,
 * approval with its journal and advance recoveries, cancellation), payments, advances, bonus runs,
 * advice CSV, payslips, permissions and isolation. November 2026: 30 days, Fridays 6/13/20/27 off.
 */
class PayrollTest extends TestCase
{
    use InteractsWithHr, InteractsWithTenancy, ReadsExports, ReadsJournals, RefreshDatabase;

    private const STRUCTURE = ['effective_from' => '2025-01-01', 'basic' => '10000', 'house_rent' => '5000', 'medical' => '1000', 'conveyance' => '1000', 'tds_monthly' => '500', 'pf_enabled' => true];

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(CarbonImmutable::parse('2026-12-05 10:00', 'Asia/Dhaka'));
    }

    /**
     * The organization with Karim (paid by bank, full structure with PF and TDS, an advance) and Rina
     * (joined 11 Nov, cash), both with November attendance; the caller is the admin.
     *
     * @return array{org: Organization, admin: User, branch: object, karim: array<string, mixed>, rina: array<string, mixed>, advance: array<string, mixed>}
     */
    private function payrollShop(): array
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $this->actingAsUser($admin);
        $this->putJson('/api/v1/hr/settings', ['late_days_per_absence' => 3, 'pf_employee_percent' => '10', 'pf_employer_percent' => '10'])->assertOk()
            ->assertJsonPath('data.late_days_per_absence', 3)->assertJsonPath('data.pf_employee_percent', '10.00')->assertJsonPath('data.absence_basis', 'gross')->assertJsonPath('data.round_net_to', '1');
        $karim = $this->hireEmployee($branch->id, ['payment_method' => 'bank', 'bank_name' => 'Dutch-Bangla Bank', 'bank_account' => '1231100045678']);
        $rina = $this->hireEmployee($branch->id, ['name' => 'Rina Akter', 'phone' => '01711111111', 'joined_on' => '2026-11-11', 'payment_method' => 'mobile', 'mobile_wallet' => '01812345678']);
        $this->hireEmployee($branch->id, ['name' => 'Jamal No-Salary', 'phone' => '01722222222']);
        $this->salary($karim['id'], self::STRUCTURE)->assertCreated();
        $this->salary($rina['id'], ['effective_from' => '2026-11-11', 'basic' => '9000', 'house_rent' => '6000'])->assertCreated();
        $advance = $this->postJson('/api/v1/hr/advances', ['employee_id' => $karim['id'], 'kind' => 'advance', 'amount' => '3000', 'given_on' => '2026-10-25',
            'method' => 'cash', 'installment_amount' => '1000', 'start_period' => '2026-11', 'reason' => 'Medical'], $this->key())->assertCreated()->json('data');

        $this->attendance($org, $branch->id, $karim['id'], '2026-11-01', [
            '2026-11-02' => 'absent', '2026-11-03' => 'absent', '2026-11-04' => 'half_day', '2026-11-05' => 'half_day',
            '2026-11-07' => 'late', '2026-11-08' => 'late', '2026-11-09' => 'late', '2026-11-10' => ['late', 600], '2026-11-30' => null,
        ]);
        $this->attendance($org, $branch->id, $rina['id'], '2026-11-11', []);

        return compact('org', 'admin', 'branch', 'karim', 'rina', 'advance');
    }

    public function test_salary_structures_keep_history_pick_the_effective_one_and_need_payroll_permissions(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-11-20 10:00', 'Asia/Dhaka'));
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $karim = $this->hireEmployee($branch->id);
        $this->salary($karim['id'], ['effective_from' => '2026-12-01', 'basic' => '12000', 'house_rent' => '6000'])->assertCreated();
        $this->salary($karim['id'], ['effective_from' => '2026-10-01', 'basic' => '-1'])->assertStatus(422);
        $salary = $this->salary($karim['id'], ['effective_from' => '2026-10-01'] + self::STRUCTURE)->assertCreated()
            ->assertJsonPath('data.current.effective_from', '2026-10-01')->assertJsonPath('data.current.gross', '17000.00')
            ->assertJsonPath('data.current.pf_enabled', true)->assertJsonPath('data.locked_through', null)->json('data');
        $this->assertSame(['2026-12-01', '2026-10-01'], array_column($salary['history'], 'effective_from'));
        $this->assertSame('18000.00', $salary['history'][0]['gross']);
        // The same date replaces the structure.
        $this->salary($karim['id'], ['effective_from' => '2026-12-01', 'basic' => '12500', 'house_rent' => '6000'])->assertCreated()->assertJsonCount(2, 'data.history')
            ->assertJsonPath('data.history.0.basic', '12500.00');

        $audit = AuditLog::query()->withoutGlobalScopes()->where('action', 'payroll.structure_saved')->latest('id')->first();
        $this->assertSame(['basic' => '12000.00', 'gross' => '18000.00'], array_intersect_key($audit->old_values, ['basic' => 1, 'gross' => 1]));
        $this->assertSame('12500.00', $audit->new_values['basic']);

        // The employee list and profile show the gross in force today with payroll.view only.
        $this->getJson('/api/v1/hr/employees')->assertOk()->assertJsonPath('data.0.gross_salary', '17000.00');
        $this->getJson("/api/v1/hr/employees/{$karim['id']}")->assertJsonPath('data.gross_salary', '17000.00');
        $manager = $this->createUserWithRole($org, SystemRole::BranchManager, [$branch->id]);
        $this->actingAsUser($manager);
        $this->assertArrayNotHasKey('gross_salary', $this->getJson('/api/v1/hr/employees')->assertOk()->json('data.0'));
        $this->assertArrayNotHasKey('gross_salary', $this->getJson("/api/v1/hr/employees/{$karim['id']}")->assertOk()->json('data'));
        $this->getJson("/api/v1/hr/employees/{$karim['id']}/salary")->assertForbidden();
        $this->salary($karim['id'], self::STRUCTURE)->assertForbidden();
        $this->getJson('/api/v1/hr/payroll-runs')->assertForbidden();
        $this->getJson('/api/v1/hr/advances')->assertForbidden();

        // The accountant sees salaries but does not set them.
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Accountant, [$branch->id]));
        $this->getJson("/api/v1/hr/employees/{$karim['id']}/salary")->assertOk()->assertJsonPath('data.current.basic', '10000.00');
        $this->salary($karim['id'], self::STRUCTURE)->assertForbidden();

        // Another organization cannot see it.
        ['admin' => $other] = $this->provisionTenant('Beta');
        $this->actingAsUser($other);
        $this->getJson("/api/v1/hr/employees/{$karim['id']}/salary")->assertNotFound();
    }

    public function test_a_salary_run_is_computed_from_the_month_approved_into_the_books_and_cancelled_back(): void
    {
        ['org' => $org, 'admin' => $admin, 'branch' => $branch, 'karim' => $karim, 'rina' => $rina, 'advance' => $advance] = $this->payrollShop();
        $this->assertSame(['dr employee_advances 3000.00', 'cr cash 3000.00'], $this->journalLines('employee_advance', $advance['id'], 'post', $branch->id));

        $response = $this->postJson('/api/v1/hr/payroll-runs', ['branch_id' => $branch->id, 'kind' => 'salary', 'period' => '2026-11'])->assertCreated()
            ->assertJsonPath('data.number', 'PAY-000001')->assertJsonPath('data.status', 'draft')->assertJsonPath('data.employees', 2);
        $this->assertSame([['code' => 'EMP-000003', 'name' => 'Jamal No-Salary', 'reason' => 'no_salary_structure']], array_map(fn ($s) => array_diff_key($s, ['employee_id' => 1]), $response->json('meta.skipped')));
        $run = $response->json('data');
        $lines = collect($run['lines'])->keyBy('employee.code');

        $k = $lines['EMP-000001'];
        $this->assertSame(['bank', 'Dutch-Bangla Bank', '••••5678'], [$k['payment_method'], $k['bank_name'], $k['account_masked']]);
        $this->assertSame([30, 30, '4.00', '10.00'], [$k['days_in_month'], $k['employment_days'], $k['unpaid_days'], $k['overtime_hours']]);
        $this->assertEquals(['absent' => 2, 'half_days' => 2, 'late_days' => 4, 'lates_converted' => 1, 'unmarked' => 1, 'unmarked_as_absent' => 0], array_intersect_key($k['unpaid_breakdown'], array_flip(['absent', 'half_days', 'late_days', 'lates_converted', 'unmarked', 'unmarked_as_absent'])));
        $this->assertSame(
            ['17000.00', '2266.67', '961.54', '0.00', '500.00', '1000.00', '1000.00', '1000.00', '0.00', '15694.87', '2500.00', '0.13', '13195.00', '0.00'],
            [$k['prorated_gross'], $k['absence_deduction'], $k['overtime_pay'], $k['additions'], $k['tds'], $k['pf_employee'], $k['pf_employer'], $k['advance_recovery'],
                $k['other_deductions'], $k['gross_earned'], $k['total_deductions'], $k['rounding'], $k['net_pay'], $k['paid_amount']],
        );
        $this->assertEquals([['code' => 'unmarked_days', 'blocking' => false, 'days' => 1, 'counted_as' => 'present']], $k['warnings']);
        $r = $lines['EMP-000002'];
        $this->assertSame([20, '15000.00', '10000.00', '0.00', '0.00', '10000.00', '018••••678'], [$r['employment_days'], $r['structure']['gross'], $r['prorated_gross'], $r['tds'], $r['pf_employee'], $r['net_pay'], $r['account_masked']]);
        $this->assertSame(['gross' => '25694.87', 'deductions' => '2500.00', 'net' => '23195.00', 'paid' => '0.00'], array_intersect_key($run['totals'], array_flip(['gross', 'deductions', 'net', 'paid'])));
        $this->assertSame([['method' => 'bank', 'employees' => 1, 'net' => '13195.00', 'paid' => '0.00'], ['method' => 'mobile', 'employees' => 1, 'net' => '10000.00', 'paid' => '0.00']], $run['totals_by_method']);
        $this->assertNull($this->journal('payroll_run', $run['id']));

        // One salary run per branch and month.
        $this->postJson('/api/v1/hr/payroll-runs', ['branch_id' => $branch->id, 'kind' => 'salary', 'period' => '2026-11'])->assertStatus(422)->assertJsonPath('error.code', 'PAYROLL_RUN_EXISTS');
        $this->postJson('/api/v1/hr/payroll-runs', ['branch_id' => $branch->id, 'kind' => 'salary', 'period' => '2027-01'])->assertStatus(422)->assertJsonValidationErrors('period', 'error.details');

        // With a second approver required (payroll setting), the preparer cannot approve; another admin can.
        $this->putJson('/api/v1/hr/settings', ['payroll_second_approver' => true])->assertOk()->assertJsonPath('data.payroll_second_approver', true);
        $this->postJson("/api/v1/hr/payroll-runs/{$run['id']}/approve")->assertStatus(422)->assertJsonPath('error.code', 'SELF_APPROVAL');
        $approver = $this->createUserWithRole($org, SystemRole::OrganizationAdmin);
        $this->actingAsUser($approver);
        $this->postJson("/api/v1/hr/payroll-runs/{$run['id']}/approve")->assertOk()->assertJsonPath('data.status', 'approved')->assertJsonPath('data.approved_by.id', $approver->id);
        $this->postJson("/api/v1/hr/payroll-runs/{$run['id']}/approve")->assertStatus(422)->assertJsonPath('error.code', 'PAYROLL_NOT_DRAFT');
        $this->patchJson("/api/v1/hr/payroll-runs/{$run['id']}/lines/{$k['id']}", ['additions' => '10'])->assertStatus(422)->assertJsonPath('error.code', 'PAYROLL_NOT_DRAFT');

        // The journal: Dr salaries = gross 25694.87 + employer PF 1000 + rounding 0.13; it balances exactly.
        $journal = $this->journal('payroll_run', $run['id']);
        $this->assertSame('2026-11-30', substr((string) $journal->date, 0, 10));
        $this->assertSame([
            'dr salaries 26695.00', 'cr salaries_payable 23195.00', 'cr tds_payable 500.00', 'cr pf_payable 2000.00', 'cr employee_advances 1000.00',
        ], $this->journalLines('payroll_run', $run['id'], 'post', $branch->id));
        $this->assertSame(['1000.00', 'open'], $this->advance($advance['id'], ['recovered_amount', 'status']));
        $this->getJson("/api/v1/hr/advances/{$advance['id']}")->assertOk()->assertJsonPath('data.remaining', '2000.00')
            ->assertJsonPath('data.recoveries.0.run.number', 'PAY-000001')->assertJsonPath('data.recoveries.0.amount', '1000.00')->assertJsonPath('data.recoveries.0.reversed', false);
        $this->assertNotNull(AuditLog::query()->withoutGlobalScopes()->where('action', 'payroll.run_approved')->where('new_values->total_net', '23195.00')->first());

        // The approved month is locked for new salary structures.
        $this->salary($karim['id'], ['effective_from' => '2026-11-15'] + self::STRUCTURE)->assertStatus(422)->assertJsonPath('error.code', 'PAYROLL_LOCKED_MONTH');
        $this->getJson("/api/v1/hr/employees/{$karim['id']}/salary")->assertJsonPath('data.locked_through', '2026-11-30');
        $this->salary($karim['id'], ['effective_from' => '2026-12-01'] + self::STRUCTURE)->assertCreated();

        // Cancelling the approved, unpaid run reverses the journal and gives the recovery back.
        $this->postJson("/api/v1/hr/payroll-runs/{$run['id']}/cancel", ['reason' => 'Wrong month'])->assertOk()->assertJsonPath('data.status', 'cancelled');
        $this->assertSame([
            'cr salaries 26695.00', 'dr salaries_payable 23195.00', 'dr tds_payable 500.00', 'dr pf_payable 2000.00', 'dr employee_advances 1000.00',
        ], $this->journalLines('payroll_run_cancellation', $run['id'], 'reversal', $branch->id));
        $this->assertSame(['0.00', 'open'], $this->advance($advance['id'], ['recovered_amount', 'status']));
        $this->getJson("/api/v1/hr/advances/{$advance['id']}")->assertJsonPath('data.recoveries.0.reversed', true);
        $this->postJson("/api/v1/hr/payroll-runs/{$run['id']}/cancel")->assertStatus(422)->assertJsonPath('error.code', 'PAYROLL_NOT_CANCELLABLE');

        // A new run of the month can be prepared after a cancellation; a draft is cancelled freely.
        $again = $this->postJson('/api/v1/hr/payroll-runs', ['branch_id' => $branch->id, 'kind' => 'salary', 'period' => '2026-11'])->assertCreated()->json('data');
        $this->postJson("/api/v1/hr/payroll-runs/{$again['id']}/cancel")->assertOk()->assertJsonPath('data.status', 'cancelled');
        $this->assertNull($this->journal('payroll_run', $again['id']));
        $this->assertSame(0, DB::table('journals')->where('source_type', 'payroll_run_cancellation')->where('source_id', $again['id'])->count());
        $this->getJson('/api/v1/hr/payroll-runs?status=cancelled&period=2026-11')->assertOk()->assertJsonPath('meta.pagination.total', 2);
    }

    public function test_draft_lines_are_edited_recalculated_with_manual_fields_kept_and_bounded(): void
    {
        ['branch' => $branch, 'rina' => $rina, 'karim' => $karim] = $this->payrollShop();
        $run = $this->postJson('/api/v1/hr/payroll-runs', ['branch_id' => $branch->id, 'kind' => 'salary', 'period' => '2026-11'])->assertCreated()->json('data');
        $lines = collect($run['lines'])->keyBy('employee.code');
        $line = $lines['EMP-000002']['id'];
        $edit = fn (string $id, array $changes) => $this->patchJson("/api/v1/hr/payroll-runs/{$run['id']}/lines/{$id}", $changes);
        $rinaLine = fn (TestResponse $r) => collect($r->json('data.lines'))->firstWhere('id', $line);

        $edited = $rinaLine($edit($line, ['additions' => '500', 'additions_note' => 'Eid extra', 'other_deductions' => '200', 'other_deductions_note' => 'Broken glass', 'tds' => '100'])->assertOk());
        $this->assertSame(['500.00', 'Eid extra', '200.00', '100.00', true, '10200.00'], [$edited['additions'], $edited['additions_note'], $edited['other_deductions'], $edited['tds'], $edited['tds_manual'], $edited['net_pay']]);
        $this->getJson("/api/v1/hr/payroll-runs/{$run['id']}")->assertJsonPath('data.totals.net', '23395.00');

        // Deductions beyond the earnings, a recovery beyond what is owed, negative figures: refused.
        $edit($line, ['other_deductions' => '20000'])->assertStatus(422)->assertJsonPath('error.code', 'PAYROLL_NET_NEGATIVE');
        $edit($lines['EMP-000001']['id'], ['advance_recovery' => '3000.01'])->assertStatus(422)->assertJsonValidationErrors('advance_recovery', 'error.details');
        $edit($line, ['additions' => '-5'])->assertStatus(422);
        $edit($lines['EMP-000001']['id'], ['advance_recovery' => '1500'])->assertOk();

        // Recalculate re-reads attendance (Rina absent on the 12th: 15000 ÷ 30) and keeps the manual fields.
        DB::table('attendance_days')->where('employee_id', $rina['id'])->where('date', '2026-11-12')->update(['status' => 'absent']);
        $recalculated = $this->postJson("/api/v1/hr/payroll-runs/{$run['id']}/recalculate")->assertOk()->assertJsonPath('meta.skipped.0.reason', 'no_salary_structure');
        $after = $rinaLine($recalculated);
        $this->assertSame(['500.00', '500.00', 'Eid extra', '200.00', '100.00', '9700.00'], [$after['absence_deduction'], $after['additions'], $after['additions_note'], $after['other_deductions'], $after['tds'], $after['net_pay']]);
        $karimLine = collect($recalculated->json('data.lines'))->firstWhere('employee.code', 'EMP-000001');
        $this->assertSame(['1500.00', true], [$karimLine['advance_recovery'], $karimLine['advance_recovery_manual']]);

        // NULL puts TDS back to the automatic figure.
        $this->assertSame(['0.00', false], array_values(array_intersect_key($rinaLine($edit($line, ['tds' => null])->assertOk()), ['tds' => 1, 'tds_manual' => 1])));
        $this->assertNotNull(AuditLog::query()->withoutGlobalScopes()->where('action', 'payroll.line_edited')->first());
        $this->assertSame($karim['id'], $karimLine['employee']['id']);
    }

    public function test_lines_are_paid_partly_and_fully_with_journals_per_method_advice_and_payslips(): void
    {
        ['org' => $org, 'admin' => $admin, 'branch' => $branch, 'karim' => $karim, 'rina' => $rina] = $this->payrollShop();
        $run = $this->approvedRun($org, $admin, $branch->id);
        $lines = collect($run['lines'])->keyBy('employee.code');
        [$k, $r] = [$lines['EMP-000001']['id'], $lines['EMP-000002']['id']];
        $pay = fn (array $body) => $this->postJson("/api/v1/hr/payroll-runs/{$run['id']}/pay", $body, $this->key());

        $this->postJson("/api/v1/hr/payroll-runs/{$run['id']}/pay", ['paid_on' => '2026-12-01', 'lines' => [['line_id' => $k]]])->assertStatus(428);
        $pay(['paid_on' => '2026-12-09', 'all' => true])->assertStatus(422)->assertJsonValidationErrors('paid_on', 'error.details');
        $pay(['paid_on' => '2026-12-01', 'lines' => [['line_id' => $k, 'amount' => '13195.01']]])->assertStatus(422)->assertJsonPath('error.code', 'PAYMENT_EXCEEDS_NET');

        // Partly by cash (override), then the rest by the employee's method (bank); the line rows are locked.
        $queries = [];
        DB::listen(function ($q) use (&$queries) {
            $queries[] = $q->sql;
        });
        $first = $pay(['paid_on' => '2026-12-01', 'lines' => [['line_id' => $k, 'amount' => '5000', 'method' => 'cash', 'reference' => 'Cash advance']]])->assertOk()
            ->assertJsonPath('data.status', 'approved')->assertJsonPath('data.totals.paid', '5000.00')->json('meta.payments.0');
        $this->assertTrue(collect($queries)->contains(fn (string $sql) => str_contains($sql, 'from "payroll_lines"') && str_contains($sql, 'for update')));
        $this->assertSame(['dr salaries_payable 5000.00', 'cr cash 5000.00'], $this->journalLines('payroll_payment', $first['id'], 'post', $branch->id));
        $second = $pay(['paid_on' => '2026-12-02', 'lines' => [['line_id' => $k]]])->assertOk()->json('meta.payments.0');
        $this->assertSame(['8195.00', 'bank'], [$second['amount'], $second['method']]);
        $this->assertSame(['dr salaries_payable 8195.00', 'cr bank 8195.00'], $this->journalLines('payroll_payment', $second['id'], 'post', $branch->id));
        $this->assertSame('2026-12-02', substr((string) $this->journal('payroll_payment', $second['id'])->date, 0, 10));
        // A second payment of a fully paid line (e.g. a competing request after the lock) is refused.
        $pay(['paid_on' => '2026-12-02', 'lines' => [['line_id' => $k]]])->assertStatus(422)->assertJsonPath('error.code', 'ALREADY_PAID');

        // Cancelling is refused once anything is paid.
        $this->postJson("/api/v1/hr/payroll-runs/{$run['id']}/cancel")->assertStatus(422)->assertJsonPath('error.code', 'PAYROLL_PAID');

        // Advice: the bKash list with the wallet in full (payroll.pay), audited without the number.
        $advice = $this->get("/api/v1/hr/payroll-runs/{$run['id']}/advice?method=mobile&format=csv")->assertOk()->assertHeader('Content-Type', 'text/csv; charset=UTF-8');
        $this->assertStringContainsString('"Rina Akter",EMP-000002,01812345678,10000.00,"PAY-000001 EMP-000002"', $advice->getContent());
        $this->assertStringNotContainsString('Karim', $this->get("/api/v1/hr/payroll-runs/{$run['id']}/advice?method=bank")->assertOk()->getContent());
        $audits = AuditLog::query()->withoutGlobalScopes()->where('action', 'payroll.advice_downloaded')->get();
        $this->assertCount(2, $audits);
        $this->assertStringNotContainsString('01812345678', json_encode($audits->map->context->all()));

        // The rest of the run ("all") by the employee's method: the run is paid.
        $all = $pay(['paid_on' => '2026-12-03', 'all' => true])->assertOk()->assertJsonPath('data.status', 'paid')->assertJsonPath('data.totals.paid', '23195.00')->json('meta.payments');
        $this->assertSame([[$r, '10000.00', 'mobile']], array_map(fn ($p) => [$p['line_id'], $p['amount'], $p['method']], $all));
        $this->assertSame(['dr salaries_payable 10000.00', 'cr mobile 10000.00'], $this->journalLines('payroll_payment', $all[0]['id'], 'post', $branch->id));
        $pay(['paid_on' => '2026-12-03', 'all' => true])->assertStatus(422)->assertJsonPath('error.code', 'ALREADY_PAID');
        $this->assertSame('0.00', $this->books($org)['balances']['salaries_payable']);

        // Payslip and salary sheet (PDF), salary sheet CSV.
        $pdf = $this->fakePdfRenderer();
        $this->get("/api/v1/hr/payroll-runs/{$run['id']}/lines/{$k}/payslip")->assertOk()->assertHeader('Content-Type', 'application/pdf');
        $html = $pdf->lastHtml();
        $this->assertStringContainsString('Taka thirteen thousand one hundred ninety-five only', $html);
        $this->assertStringContainsString('••••5678', $html);
        $this->assertStringNotContainsString('1231100045678', $html);
        $this->assertStringContainsString('November 2026', $html);
        $this->get("/api/v1/hr/payroll-runs/{$run['id']}/salary-sheet")->assertOk()->assertHeader('Content-Type', 'application/pdf');
        $this->assertTrue($pdf->rendered[1]['landscape']);
        $this->assertStringContainsString('23,195.00', $pdf->lastHtml());
        $csv = $this->get("/api/v1/hr/payroll-runs/{$run['id']}/salary-sheet?format=csv")->assertOk()->getContent();
        $this->assertStringContainsString('EMP-000001,"Karim Uddin",,17000.00,30,30,4.00,17000.00,2266.67', $csv);

        // The employee's own payslips: the cashier linked to Karim sees his line only.
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        $this->patchJson("/api/v1/hr/employees/{$karim['id']}", ['user_id' => $cashier->id])->assertOk();
        $this->actingAsUser($cashier);
        $this->getJson('/api/v1/hr/me/payslips')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.line_id', $k)
            ->assertJsonPath('data.0.net_pay', '13195.00')->assertJsonPath('data.0.paid_amount', '13195.00')->assertJsonPath('data.0.run.period', '2026-11');
        $this->get("/api/v1/hr/me/payslips/{$k}")->assertOk()->assertHeader('Content-Type', 'application/pdf');
        $this->get("/api/v1/hr/me/payslips/{$r}")->assertNotFound();
        $this->get("/api/v1/hr/payroll-runs/{$run['id']}/lines/{$k}/payslip")->assertForbidden();
        $this->getJson("/api/v1/hr/payroll-runs/{$run['id']}")->assertForbidden();
        $this->getJson("/api/v1/hr/employees/{$rina['id']}/salary")->assertForbidden();
    }

    public function test_advice_needs_payroll_pay_and_runs_are_scoped_to_branch_and_organization(): void
    {
        ['org' => $org, 'admin' => $admin, 'branch' => $branch] = $this->payrollShop();
        $run = $this->approvedRun($org, $admin, $branch->id);
        $second = $this->createBranch($org, 'B2');

        // payroll.view without payroll.pay: the run, not the advice or payments.
        $viewer = $this->roleUser($org, ['payroll.view'], [$branch->id]);
        $this->actingAsUser($viewer);
        $this->getJson("/api/v1/hr/payroll-runs/{$run['id']}")->assertOk();
        $this->get("/api/v1/hr/payroll-runs/{$run['id']}/advice?method=bank")->assertForbidden();
        $this->postJson("/api/v1/hr/payroll-runs/{$run['id']}/pay", ['paid_on' => '2026-12-01', 'all' => true], $this->key())->assertForbidden();
        $this->postJson("/api/v1/hr/payroll-runs/{$run['id']}/cancel")->assertForbidden();
        $this->postJson('/api/v1/hr/advances', [], $this->key())->assertForbidden();

        // payroll.manage without payroll.approve cannot approve, nor cancel an approved run.
        $manager = $this->roleUser($org, ['payroll.view', 'payroll.manage'], [$branch->id]);
        $this->actingAsUser($manager);
        $this->postJson("/api/v1/hr/payroll-runs/{$run['id']}/approve")->assertForbidden();
        $this->postJson("/api/v1/hr/payroll-runs/{$run['id']}/cancel")->assertForbidden();
        $this->postJson('/api/v1/hr/advances', [], $this->key())->assertForbidden();

        // The accountant (payroll.view + payroll.pay) downloads the advice with the number in full.
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Accountant, [$branch->id]));
        $this->assertStringContainsString(',1231100045678,13195.00,', $this->get("/api/v1/hr/payroll-runs/{$run['id']}/advice?method=bank")->assertOk()->getContent());
        $this->postJson("/api/v1/hr/payroll-runs/{$run['id']}/approve")->assertForbidden();

        // A user of another branch does not see the run; another organization neither.
        $this->actingAsUser($this->roleUser($org, ['payroll.view', 'payroll.manage', 'payroll.pay'], [$second->id]));
        $this->getJson("/api/v1/hr/payroll-runs/{$run['id']}")->assertNotFound();
        $this->getJson('/api/v1/hr/payroll-runs')->assertOk()->assertJsonPath('meta.pagination.total', 0);
        $this->postJson('/api/v1/hr/payroll-runs', ['branch_id' => $branch->id, 'kind' => 'bonus', 'period' => '2026-11', 'festival_name' => 'Eid'])->assertStatus(422)->assertJsonValidationErrors('branch_id', 'error.details');
        $this->getJson('/api/v1/hr/advances')->assertOk()->assertJsonPath('meta.pagination.total', 0);
        ['admin' => $other] = $this->provisionTenant('Beta');
        $this->actingAsUser($other);
        $this->getJson("/api/v1/hr/payroll-runs/{$run['id']}")->assertNotFound();
        $this->get("/api/v1/hr/payroll-runs/{$run['id']}/lines/{$run['lines'][0]['id']}/payslip")->assertNotFound();
        $this->getJson('/api/v1/hr/payroll-runs')->assertOk()->assertJsonPath('meta.pagination.total', 0);
    }

    public function test_festival_bonus_runs_pay_eligible_staff_without_deductions(): void
    {
        ['org' => $org, 'branch' => $branch, 'advance' => $advance] = $this->payrollShop();
        $salma = $this->hireEmployee($branch->id, ['name' => 'Salma', 'phone' => '01733333333', 'joined_on' => '2026-05-01']);
        $this->salary($salma['id'], ['effective_from' => '2026-05-01', 'basic' => '8000', 'house_rent' => '4000'])->assertCreated();

        $bonus = fn (array $extra = []) => $this->postJson('/api/v1/hr/payroll-runs', $extra + ['branch_id' => $branch->id, 'kind' => 'bonus', 'period' => '2026-11', 'festival_name' => 'Eid-ul-Adha']);
        $this->postJson('/api/v1/hr/payroll-runs', ['branch_id' => $branch->id, 'kind' => 'bonus', 'period' => '2026-11'])->assertStatus(422)->assertJsonValidationErrors('festival_name', 'error.details');
        $response = $bonus()->assertCreated()->assertJsonPath('data.bonus_percent', '100.00')->assertJsonPath('data.employees', 1);
        $this->assertEqualsCanonicalizing([['EMP-000002', 'not_eligible'], ['EMP-000003', 'no_salary_structure'], ['EMP-000004', 'not_eligible']],
            array_map(fn ($s) => [$s['code'], $s['reason']], $response->json('meta.skipped')));
        $line = $response->json('data.lines.0');
        $this->assertSame(['EMP-000001', '10000.00', '0.00', '0.00', '0.00', '0.00', '0.00', '10000.00', 23],
            [$line['employee']['code'], $line['bonus'], $line['absence_deduction'], $line['tds'], $line['pf_employee'], $line['pf_employer'], $line['advance_recovery'], $line['net_pay'], $line['attendance']['service_months']]);
        $bonus()->assertStatus(422)->assertJsonPath('error.code', 'PAYROLL_RUN_EXISTS');
        $this->postJson("/api/v1/hr/payroll-runs/{$response->json('data.id')}/cancel")->assertOk();

        // Pro-rata below the minimum service (Salma: 7 of 12 months), at 50 %.
        $this->putJson('/api/v1/hr/settings', ['festival_bonus_prorate' => true])->assertOk()->assertJsonPath('data.festival_bonus_prorate', true);
        $run = $bonus(['bonus_percent' => '50'])->assertCreated()->json('data');
        $this->assertSame(['EMP-000001' => '5000.00', 'EMP-000004' => '2333.33'], collect($run['lines'])->mapWithKeys(fn ($l) => [$l['employee']['code'] => $l['bonus']])->all());
        $this->assertSame(['5000.00', '2333.00'], collect($run['lines'])->pluck('net_pay')->all());

        $this->actingAsUser($this->createUserWithRole($org, SystemRole::OrganizationAdmin));
        $this->postJson("/api/v1/hr/payroll-runs/{$run['id']}/approve")->assertOk();
        $this->assertSame(['dr salaries 7333.00', 'cr salaries_payable 7333.00'], $this->journalLines('payroll_run', $run['id'], 'post', $branch->id));
        $this->assertSame(['0.00', 'open'], $this->advance($advance['id'], ['recovered_amount', 'status']));
    }

    public function test_advances_are_recovered_across_runs_until_settled_and_cancelled_only_untouched(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-11-05 10:00', 'Asia/Dhaka'));
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $this->actingAsUser($admin);
        $karim = $this->hireEmployee($branch->id);
        $this->salary($karim['id'], ['effective_from' => '2025-01-01', 'basic' => '10000'])->assertCreated();
        $give = fn (array $body) => $this->postJson('/api/v1/hr/advances', $body + ['employee_id' => $karim['id'], 'kind' => 'loan', 'amount' => '1500', 'given_on' => '2026-09-20',
            'method' => 'bank', 'installment_amount' => '1000', 'start_period' => '2026-10'], $this->key());
        $give(['installment_amount' => '2000'])->assertStatus(422)->assertJsonValidationErrors('installment_amount', 'error.details');
        $give(['given_on' => '2026-11-06'])->assertStatus(422);
        $loan = $give([])->assertCreated()->assertJsonPath('data.number', 'ADV-000001')->assertJsonPath('data.status', 'open')->json('data');
        $this->assertSame(['dr employee_advances 1500.00', 'cr bank 1500.00'], $this->journalLines('employee_advance', $loan['id'], 'post', $branch->id));
        $spare = $give(['kind' => 'advance', 'amount' => '700', 'installment_amount' => '700', 'start_period' => '2026-12', 'method' => 'mobile'])->assertCreated()->json('data');

        // October: 1000 of the loan (the advance starts in December); unmarked days count as present.
        // A single owner prepares and approves (payroll_second_approver is off by default).
        $this->getJson('/api/v1/hr/settings')->assertJsonPath('data.payroll_second_approver', false);
        $october = $this->postJson('/api/v1/hr/payroll-runs', ['branch_id' => $branch->id, 'kind' => 'salary', 'period' => '2026-10'])->assertCreated()->json('data');
        $this->assertSame(['1000.00', '9000.00', 'unmarked_days'], [$october['lines'][0]['advance_recovery'], $october['lines'][0]['net_pay'], $october['lines'][0]['warnings'][0]['code']]);
        $this->postJson("/api/v1/hr/payroll-runs/{$october['id']}/approve")->assertOk()->assertJsonPath('data.approved_by.id', $admin->id);

        // The loan cannot be cancelled once something is recovered; November recovers the last 500.
        $this->postJson("/api/v1/hr/advances/{$loan['id']}/cancel")->assertStatus(422)->assertJsonPath('error.code', 'ADVANCE_NOT_CANCELLABLE');
        $november = $this->postJson('/api/v1/hr/payroll-runs', ['branch_id' => $branch->id, 'kind' => 'salary', 'period' => '2026-11'])->assertCreated()->json('data');
        $this->assertSame('500.00', $november['lines'][0]['advance_recovery']);
        $this->postJson("/api/v1/hr/payroll-runs/{$november['id']}/approve")->assertOk();
        $this->getJson("/api/v1/hr/advances/{$loan['id']}")->assertJsonPath('data.status', 'settled')->assertJsonPath('data.remaining', '0.00')
            ->assertJsonPath('data.recoveries.0.run.period', '2026-10')->assertJsonPath('data.recoveries.1.amount', '500.00');
        $this->getJson('/api/v1/hr/advances?status=open')->assertJsonPath('meta.pagination.total', 1)->assertJsonPath('data.0.id', $spare['id']);

        // The untouched advance is cancelled with the reverse journal.
        $this->postJson("/api/v1/hr/advances/{$spare['id']}/cancel", ['reason' => 'Not taken'])->assertOk()->assertJsonPath('data.status', 'cancelled');
        $this->assertSame(['cr employee_advances 700.00', 'dr mobile 700.00'], $this->journalLines('employee_advance_cancellation', $spare['id'], 'reversal', $branch->id));
        $this->postJson("/api/v1/hr/advances/{$spare['id']}/cancel")->assertStatus(422)->assertJsonPath('error.code', 'ADVANCE_NOT_CANCELLABLE');
        $this->assertSame('0.00', $this->books($org)['balances']['employee_advances']);
    }

    public function test_payroll_settings_need_payroll_permissions_and_payroll_managers_can_pick_employees(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $this->hireEmployee($branch->id);

        // hr.manage alone: the HR fields, not the payroll ones (hidden from the read too).
        $this->actingAsUser($this->roleUser($org, ['hr.view', 'hr.manage'], [$branch->id]));
        $settings = $this->getJson('/api/v1/hr/settings')->assertOk()->json('data');
        $this->assertArrayHasKey('weekly_off_days', $settings);
        $this->assertArrayNotHasKey('absence_basis', $settings);
        $this->assertArrayNotHasKey('pf_employee_percent', $settings);
        $this->putJson('/api/v1/hr/settings', ['late_after_minutes' => 20])->assertOk()->assertJsonPath('data.late_after_minutes', 20);
        $this->putJson('/api/v1/hr/settings', ['pf_employee_percent' => '12'])->assertForbidden();
        $this->putJson('/api/v1/hr/settings', ['late_after_minutes' => 25, 'unmarked_as' => 'absent'])->assertForbidden();
        $this->assertSame([20, 'present', '0.00'], array_values((array) DB::table('hr_settings')->where('organization_id', $org->id)->first(['late_after_minutes', 'unmarked_as', 'pf_employee_percent'])));
        $this->getJson('/api/v1/hr/employees')->assertOk();

        // payroll.manage alone: the payroll fields only; and the employee list (to pick staff).
        $this->actingAsUser($this->roleUser($org, ['payroll.view', 'payroll.manage'], [$branch->id]));
        $this->getJson('/api/v1/hr/settings')->assertOk()->assertJsonPath('data.unmarked_as', 'present');
        $this->putJson('/api/v1/hr/settings', ['unmarked_as' => 'absent', 'pf_employee_percent' => '12'])->assertOk()
            ->assertJsonPath('data.unmarked_as', 'absent')->assertJsonPath('data.pf_employee_percent', '12.00');
        $this->putJson('/api/v1/hr/settings', ['late_after_minutes' => 30])->assertForbidden();
        $this->getJson('/api/v1/hr/employees')->assertOk()->assertJsonPath('meta.pagination.total', 1)->assertJsonPath('data.0.name', 'Karim Uddin');
        $this->getJson('/api/v1/hr/employees/'.$this->getJson('/api/v1/hr/employees')->json('data.0.id'))->assertForbidden();

        // Neither: no settings, no list.
        $this->actingAsUser($this->roleUser($org, ['payroll.view', 'payroll.pay'], [$branch->id]));
        $this->getJson('/api/v1/hr/employees')->assertForbidden();
        $this->putJson('/api/v1/hr/settings', ['unmarked_as' => 'present'])->assertForbidden();
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]));
        $this->getJson('/api/v1/hr/settings')->assertForbidden();
    }

    public function test_an_approval_in_a_locked_period_dates_the_journal_on_the_first_open_day(): void
    {
        ['org' => $org, 'admin' => $admin, 'branch' => $branch] = $this->payrollShop();
        $this->patchJson('/api/v1/accounting/settings', ['locked_through' => '2026-11-30'])->assertOk();
        $run = $this->approvedRun($org, $admin, $branch->id);

        $this->assertSame('2026-12-01', substr((string) $this->journal('payroll_run', $run['id'])->date, 0, 10));
        $this->assertCount(5, $this->journalLines('payroll_run', $run['id']));
    }

    /**
     * November prepared by the caller and approved by another admin (the caller stays signed in).
     *
     * @return array<string, mixed>
     */
    private function approvedRun(Organization $org, User $caller, string $branchId): array
    {
        $run = $this->postJson('/api/v1/hr/payroll-runs', ['branch_id' => $branchId, 'kind' => 'salary', 'period' => '2026-11'])->assertCreated()->json('data');
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::OrganizationAdmin));
        $approved = $this->postJson("/api/v1/hr/payroll-runs/{$run['id']}/approve")->assertOk()->json('data');
        $this->actingAsUser($caller);

        return $approved;
    }

    /**
     * Inserts attendance rows: every working day (not Friday) of November from $from is present,
     * unless $days gives a status (or [status, approved overtime minutes]); NULL leaves the day unmarked.
     *
     * @param  array<string, string|array{0: string, 1: int}|null>  $days
     */
    private function attendance(Organization $org, string $branchId, string $employeeId, string $from, array $days): void
    {
        $rows = [];
        foreach (CarbonPeriod::create($from, '2026-11-30') as $day) {
            $date = $day->toDateString();
            if ($day->isoWeekday() === 5 || (array_key_exists($date, $days) && $days[$date] === null)) {
                continue;
            }
            [$status, $overtime] = is_array($days[$date] ?? null) ? $days[$date] : [$days[$date] ?? 'present', 0];
            $rows[] = ['id' => (string) Str::uuid7(), 'organization_id' => $org->id, 'branch_id' => $branchId, 'employee_id' => $employeeId, 'date' => $date,
                'status' => $status, 'overtime_minutes' => $overtime, 'source' => 'sheet', 'created_at' => now(), 'updated_at' => now()];
        }
        DB::table('attendance_days')->insert($rows);
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function salary(string $employeeId, array $data): TestResponse
    {
        return $this->postJson("/api/v1/hr/employees/{$employeeId}/salary", $data);
    }

    /**
     * @param  list<string>  $columns
     * @return list<mixed>
     */
    private function advance(string $id, array $columns): array
    {
        return array_values((array) DB::table('employee_advances')->where('id', $id)->first($columns));
    }

    /**
     * @param  list<string>  $permissions
     * @param  list<string>  $branchIds
     */
    private function roleUser(Organization $org, array $permissions, array $branchIds): User
    {
        $role = $this->inTenant($org, function () use ($permissions) {
            $role = Role::query()->create(['name' => 'Custom '.implode(',', $permissions)]);
            $role->permissions()->sync($permissions);

            return $role;
        });

        return $this->createUserWithRole($org, $role, $branchIds);
    }

    /**
     * @return array<string, string>
     */
    public function test_payslip_and_salary_sheet_print_in_the_staff_users_language(): void
    {
        // BN4: a Bangla user gets Bangla labels, month and amount in words (Latin digits); English is unchanged.
        ['org' => $org, 'admin' => $admin, 'branch' => $branch] = $this->payrollShop();
        $run = $this->approvedRun($org, $admin, $branch->id);
        $karim = collect($run['lines'])->firstWhere('employee.code', 'EMP-000001')['id'];
        $pdf = $this->fakePdfRenderer();

        $admin->forceFill(['locale' => 'bn'])->save();
        $this->actingAsUser($admin);
        $this->get("/api/v1/hr/payroll-runs/{$run['id']}/lines/{$karim}/payslip")->assertOk();
        $html = $pdf->lastHtml();
        foreach (['<html lang="bn">', 'পে-স্লিপ', 'বেতন — নভেম্বর 2026', 'মূল বেতন', 'বাড়িভাড়া', 'উৎসে কর কর্তন', 'ভবিষ্য তহবিল', 'নিট বেতন', '13,195.00',
            'কথায়: তেরো হাজার এক শত পঁচানব্বই টাকা মাত্র', 'ব্যাংক', 'হাজিরা', 'অনুমোদিত স্বাক্ষর'] as $text) {
            $this->assertStringContainsString($text, $html);
        }
        foreach (['Net pay', 'In words', 'Taka', 'November'] as $text) {
            $this->assertStringNotContainsString($text, Str::after($html, '<body>'));
        }
        $this->assertStringContainsString('<span class="pageNumber"></span> / <span class="totalPages"></span>', $pdf->rendered[0]['footer']);
        $this->get("/api/v1/hr/payroll-runs/{$run['id']}/salary-sheet")->assertOk();
        foreach (['বেতন শিট', 'অবস্থা: অনুমোদিত', 'মোট (2 জন)', 'নিট বেতন', 'মোবাইল'] as $text) {
            $this->assertStringContainsString($text, $pdf->lastHtml());
        }

        $admin->forceFill(['locale' => 'en'])->save();
        $this->actingAsUser($admin);
        $this->get("/api/v1/hr/payroll-runs/{$run['id']}/lines/{$karim}/payslip")->assertOk();
        foreach (['<html lang="en">', 'Payslip', 'Salary — November 2026', 'Net pay', 'In words: Taka thirteen thousand one hundred ninety-five only', 'Bank', 'Authorised signature'] as $text) {
            $this->assertStringContainsString($text, $pdf->lastHtml());
        }
        $this->assertStringContainsString('<span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>', $pdf->rendered[2]['footer']);
        $this->get("/api/v1/hr/payroll-runs/{$run['id']}/salary-sheet")->assertOk();
        foreach (['Salary sheet', 'Status: Approved', 'Total (2)', 'Mobile'] as $text) {
            $this->assertStringContainsString($text, $pdf->lastHtml());
        }
    }

    private function key(): array
    {
        return ['Idempotency-Key' => (string) Str::uuid()];
    }
}
