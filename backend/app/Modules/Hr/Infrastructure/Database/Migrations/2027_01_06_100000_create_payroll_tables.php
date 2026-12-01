<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * HR2 payroll: payroll settings on hr_settings, salary structures (history), payroll runs and
 * their lines (snapshots), salary payments, employee advances / loans and their recoveries.
 * Amounts are numeric(14,2).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('hr_settings', function (Blueprint $table) {
            $table->string('absence_basis', 5)->default('gross');
            $table->decimal('half_day_counts', 3, 2)->default('0.5');
            $table->unsignedSmallInteger('late_days_per_absence')->default(0);
            $table->string('unmarked_as', 7)->default('present');
            $table->decimal('overtime_multiplier', 4, 2)->default('2');
            $table->unsignedSmallInteger('overtime_hours_basis')->default(208);
            $table->decimal('pf_employee_percent', 5, 2)->default('0');
            $table->decimal('pf_employer_percent', 5, 2)->default('0');
            $table->decimal('round_net_to', 3, 2)->default('1');
            $table->decimal('festival_bonus_percent', 6, 2)->default('100');
            $table->unsignedSmallInteger('festival_bonus_min_service_months')->default(12);
            $table->boolean('festival_bonus_prorate')->default(false);
            // A second person (not the preparer) must approve payroll runs.
            $table->boolean('payroll_second_approver')->default(false);
        });

        Schema::create('salary_structures', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('employee_id')->constrained()->restrictOnDelete();
            $table->date('effective_from');
            foreach (['basic', 'house_rent', 'medical', 'conveyance', 'other_allowance', 'tds_monthly'] as $column) {
                $table->decimal($column, 14, 2)->default('0');
            }
            $table->boolean('pf_enabled')->default(false);
            $table->text('notes')->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->unique(['employee_id', 'effective_from']);
            $table->index('organization_id');
        });

        Schema::create('payroll_runs', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('branch_id')->constrained()->restrictOnDelete();
            $table->string('number', 30);
            $table->string('kind', 6);
            $table->char('period', 7);
            $table->string('festival_name', 100)->nullable();
            $table->decimal('bonus_percent', 6, 2)->nullable();
            $table->string('status', 10)->default('draft');
            foreach (['total_gross', 'total_deductions', 'total_net', 'total_paid'] as $column) {
                $table->decimal($column, 14, 2)->default('0');
            }
            $table->foreignUuid('prepared_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('approved_at')->nullable();
            $table->foreignUuid('cancelled_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('cancelled_at')->nullable();
            $table->text('notes')->nullable();
            $table->timestampsTz();

            $table->unique(['organization_id', 'number']);
            $table->index(['organization_id', 'branch_id', 'period']);
        });
        DB::statement("CREATE UNIQUE INDEX payroll_runs_salary_unique ON payroll_runs (branch_id, period) WHERE kind = 'salary' AND status <> 'cancelled'");
        DB::statement("CREATE UNIQUE INDEX payroll_runs_bonus_unique ON payroll_runs (branch_id, period, lower(festival_name)) WHERE kind = 'bonus' AND status <> 'cancelled'");

        Schema::create('payroll_lines', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('payroll_run_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('employee_id')->constrained()->restrictOnDelete();
            // Snapshots of the employee.
            $table->string('employee_code', 40);
            $table->string('employee_name', 150);
            $table->string('designation', 100)->nullable();
            $table->string('payment_method', 10);
            $table->string('bank_name', 100)->nullable();
            $table->string('account_masked', 30)->nullable();
            // Snapshot of the salary structure in force.
            $table->foreignUuid('salary_structure_id')->nullable()->constrained()->nullOnDelete();
            foreach (['basic', 'house_rent', 'medical', 'conveyance', 'other_allowance', 'structure_gross', 'tds_monthly'] as $column) {
                $table->decimal($column, 14, 2)->default('0');
            }
            $table->boolean('pf_enabled')->default(false);
            // Attendance figures.
            $table->unsignedSmallInteger('days_in_month');
            $table->unsignedSmallInteger('employment_days');
            $table->decimal('unpaid_days', 5, 2)->default('0');
            $table->jsonb('unpaid_breakdown')->default('{}');
            $table->jsonb('attendance')->default('{}');
            $table->decimal('overtime_hours', 7, 2)->default('0');
            // Earnings and deductions.
            foreach (['prorated_gross', 'absence_deduction', 'overtime_pay', 'bonus', 'additions'] as $column) {
                $table->decimal($column, 14, 2)->default('0');
            }
            $table->string('additions_note', 255)->nullable();
            $table->decimal('tds', 14, 2)->default('0');
            $table->boolean('tds_manual')->default(false);
            $table->decimal('pf_employee', 14, 2)->default('0');
            $table->decimal('pf_employer', 14, 2)->default('0');
            $table->decimal('advance_recovery', 14, 2)->default('0');
            $table->boolean('advance_recovery_manual')->default(false);
            $table->decimal('other_deductions', 14, 2)->default('0');
            $table->string('other_deductions_note', 255)->nullable();
            // Totals.
            $table->decimal('gross_earned', 14, 2)->default('0');
            $table->decimal('total_deductions', 14, 2)->default('0');
            $table->decimal('rounding', 8, 2)->default('0');
            $table->decimal('net_pay', 14, 2)->default('0');
            $table->decimal('paid_amount', 14, 2)->default('0');
            $table->jsonb('warnings')->default('[]');
            $table->timestampsTz();

            $table->unique(['payroll_run_id', 'employee_id']);
            $table->index(['organization_id', 'employee_id']);
        });

        Schema::create('payroll_payments', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('payroll_run_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('payroll_line_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('employee_id')->constrained()->restrictOnDelete();
            $table->decimal('amount', 14, 2);
            $table->string('method', 10);
            $table->date('paid_on');
            $table->string('reference', 100)->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->index(['organization_id', 'paid_on']);
            $table->index('payroll_run_id');
            $table->index('payroll_line_id');
        });

        Schema::create('employee_advances', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('employee_id')->constrained()->restrictOnDelete();
            // The employee's branch when given (the journal's branch).
            $table->foreignUuid('branch_id')->constrained()->restrictOnDelete();
            $table->string('number', 30);
            $table->string('kind', 7);
            $table->decimal('amount', 14, 2);
            $table->date('given_on');
            $table->string('method', 10);
            $table->string('reference', 100)->nullable();
            $table->decimal('installment_amount', 14, 2);
            $table->char('start_period', 7);
            $table->decimal('recovered_amount', 14, 2)->default('0');
            $table->string('status', 10)->default('open');
            $table->text('reason')->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('cancelled_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('cancelled_at')->nullable();
            $table->timestampsTz();

            $table->unique(['organization_id', 'number']);
            $table->index(['organization_id', 'employee_id', 'status']);
            $table->index(['organization_id', 'given_on']);
        });

        Schema::create('advance_recoveries', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('employee_advance_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('payroll_run_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('payroll_line_id')->constrained()->restrictOnDelete();
            $table->decimal('amount', 14, 2);
            // Set when the run is cancelled (the amount is given back to the advance).
            $table->timestampTz('reversed_at')->nullable();
            $table->timestampsTz();

            $table->index('employee_advance_id');
            $table->index('payroll_run_id');
        });

        $period = "~ '^[0-9]{4}-(0[1-9]|1[0-2])$'";
        $checks = [
            'hr_settings' => [
                'hr_settings_payroll_check' => "absence_basis IN ('gross', 'basic') AND unmarked_as IN ('present', 'absent') AND round_net_to IN (1, 0.01)"
                    .' AND half_day_counts BETWEEN 0 AND 1 AND overtime_multiplier > 0 AND overtime_hours_basis > 0'
                    .' AND pf_employee_percent BETWEEN 0 AND 100 AND pf_employer_percent BETWEEN 0 AND 100 AND festival_bonus_percent >= 0',
            ],
            'salary_structures' => [
                'salary_structures_amounts_check' => 'basic >= 0 AND house_rent >= 0 AND medical >= 0 AND conveyance >= 0 AND other_allowance >= 0 AND tds_monthly >= 0',
            ],
            'payroll_runs' => [
                'payroll_runs_kind_check' => "kind IN ('salary', 'bonus') AND (kind = 'bonus') = (festival_name IS NOT NULL) AND (kind = 'bonus') = (bonus_percent IS NOT NULL)",
                'payroll_runs_period_check' => "period {$period}",
                'payroll_runs_status_check' => "status IN ('draft', 'approved', 'paid', 'cancelled')",
                'payroll_runs_paid_check' => 'total_paid >= 0 AND total_paid <= total_net',
            ],
            'payroll_lines' => [
                'payroll_lines_amounts_check' => 'net_pay >= 0 AND paid_amount >= 0 AND paid_amount <= net_pay AND additions >= 0 AND other_deductions >= 0'
                    .' AND tds >= 0 AND advance_recovery >= 0 AND pf_employee >= 0 AND pf_employer >= 0',
                'payroll_lines_payment_method_check' => "payment_method IN ('cash', 'bank', 'mobile')",
            ],
            'payroll_payments' => [
                'payroll_payments_amount_check' => 'amount > 0',
                'payroll_payments_method_check' => "method IN ('cash', 'bank', 'mobile')",
            ],
            'employee_advances' => [
                'employee_advances_kind_check' => "kind IN ('advance', 'loan')",
                'employee_advances_status_check' => "status IN ('open', 'settled', 'cancelled')",
                'employee_advances_method_check' => "method IN ('cash', 'bank', 'mobile')",
                'employee_advances_amounts_check' => 'amount > 0 AND installment_amount > 0 AND recovered_amount >= 0 AND recovered_amount <= amount',
                'employee_advances_period_check' => "start_period {$period}",
            ],
            'advance_recoveries' => [
                'advance_recoveries_amount_check' => 'amount > 0',
            ],
        ];
        foreach ($checks as $table => $constraints) {
            foreach ($constraints as $name => $expression) {
                DB::statement("ALTER TABLE {$table} ADD CONSTRAINT {$name} CHECK ({$expression})");
            }
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('advance_recoveries');
        Schema::dropIfExists('employee_advances');
        Schema::dropIfExists('payroll_payments');
        Schema::dropIfExists('payroll_lines');
        Schema::dropIfExists('payroll_runs');
        Schema::dropIfExists('salary_structures');
        DB::statement('ALTER TABLE hr_settings DROP CONSTRAINT IF EXISTS hr_settings_payroll_check');
        Schema::table('hr_settings', function (Blueprint $table) {
            $table->dropColumn([
                'absence_basis', 'half_day_counts', 'late_days_per_absence', 'unmarked_as', 'overtime_multiplier', 'overtime_hours_basis',
                'pf_employee_percent', 'pf_employer_percent', 'round_net_to', 'festival_bonus_percent', 'festival_bonus_min_service_months', 'festival_bonus_prorate',
                'payroll_second_approver',
            ]);
        });
    }
};
