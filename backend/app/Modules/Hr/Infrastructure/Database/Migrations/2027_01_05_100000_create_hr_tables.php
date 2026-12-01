<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * HR1: staff records (employees, departments, designations), HR settings, the holiday calendar,
 * leave types / requests and daily attendance. Employees are separate from sign-in users and may
 * be linked to one (at most one employee per user).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('hr_settings', function (Blueprint $table) {
            $table->foreignUuid('organization_id')->primary()->constrained()->restrictOnDelete();
            // ISO weekday numbers (1 = Monday … 7 = Sunday); Friday by default.
            $table->jsonb('weekly_off_days')->default('[5]');
            $table->time('work_starts_at')->default('09:00');
            $table->decimal('work_hours_per_day', 4, 2)->default('8');
            $table->unsignedSmallInteger('late_after_minutes')->default(15);
            $table->unsignedSmallInteger('half_day_after_minutes')->default(240);
            $table->unsignedSmallInteger('earned_leave_days_per')->default(18);
            $table->timestampsTz();
        });

        Schema::create('hr_branch_settings', function (Blueprint $table) {
            $table->foreignUuid('branch_id')->primary()->constrained()->restrictOnDelete();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            // NULL = the organization's weekly off days.
            $table->jsonb('weekly_off_days')->nullable();
            $table->timestampsTz();
        });

        foreach (['departments', 'designations'] as $name) {
            Schema::create($name, function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
                $table->string('name', 100);
                $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestampsTz();
            });
            DB::statement("CREATE UNIQUE INDEX {$name}_name_unique ON {$name} (organization_id, lower(name))");
        }

        Schema::create('employees', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('branch_id')->constrained()->restrictOnDelete();
            $table->string('code', 40);
            $table->foreignUuid('user_id')->nullable()->unique()->constrained('users')->nullOnDelete();
            $table->string('name', 150);
            $table->string('name_bn', 150)->nullable();
            $table->string('phone', 20);
            $table->string('email', 150)->nullable();
            $table->string('nid', 30)->nullable();
            $table->date('date_of_birth')->nullable();
            $table->string('gender', 10)->nullable();
            $table->text('address')->nullable();
            $table->string('emergency_contact_name', 150)->nullable();
            $table->string('emergency_contact_phone', 20)->nullable();
            $table->foreignUuid('department_id')->nullable()->constrained()->restrictOnDelete();
            $table->foreignUuid('designation_id')->nullable()->constrained()->restrictOnDelete();
            $table->string('employment_type', 20);
            $table->date('joined_on');
            $table->date('confirmed_on')->nullable();
            $table->date('left_on')->nullable();
            $table->string('leaving_reason', 255)->nullable();
            $table->string('status', 20)->default('active');
            $table->string('payment_method', 10)->default('cash');
            $table->string('bank_name', 100)->nullable();
            $table->string('bank_account', 40)->nullable();
            $table->string('mobile_wallet', 20)->nullable();
            $table->text('notes')->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->unique(['organization_id', 'code']);
            $table->index(['organization_id', 'branch_id', 'status']);
            $table->index('department_id');
            $table->index('designation_id');
        });

        Schema::create('holidays', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            // NULL = every branch.
            $table->foreignUuid('branch_id')->nullable()->constrained()->restrictOnDelete();
            $table->date('date');
            $table->string('name', 150);
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->index(['organization_id', 'date']);
        });
        DB::statement('CREATE UNIQUE INDEX holidays_org_branch_date_unique ON holidays (organization_id, branch_id, date) NULLS NOT DISTINCT');

        Schema::create('leave_types', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->string('name', 100);
            $table->string('code', 20);
            $table->boolean('paid')->default(true);
            // NULL = no yearly limit (fixed accrual) — ignored for earned accrual.
            $table->decimal('days_per_year', 5, 1)->nullable();
            $table->string('accrual', 10)->default('fixed');
            $table->decimal('carry_forward_max', 5, 1)->nullable();
            $table->boolean('requires_document')->default(false);
            $table->boolean('is_active')->default(true);
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();
        });
        DB::statement('CREATE UNIQUE INDEX leave_types_name_unique ON leave_types (organization_id, lower(name))');
        DB::statement('CREATE UNIQUE INDEX leave_types_code_unique ON leave_types (organization_id, lower(code))');

        Schema::create('leave_requests', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('employee_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('leave_type_id')->constrained()->restrictOnDelete();
            $table->date('starts_on');
            $table->date('ends_on');
            $table->boolean('half_day')->default(false);
            // Working days (weekly off days and holidays left out).
            $table->decimal('days', 5, 1);
            $table->text('reason')->nullable();
            $table->string('status', 10)->default('pending');
            $table->foreignUuid('requested_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('decided_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('decided_at')->nullable();
            $table->string('decision_note', 255)->nullable();
            $table->timestampsTz();

            $table->index(['organization_id', 'employee_id', 'starts_on']);
            $table->index(['organization_id', 'status', 'starts_on']);
            $table->index('leave_type_id');
        });

        Schema::create('attendance_days', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('branch_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('employee_id')->constrained()->restrictOnDelete();
            $table->date('date');
            $table->string('status', 12);
            $table->timestampTz('clock_in_at')->nullable();
            $table->timestampTz('clock_out_at')->nullable();
            $table->integer('worked_minutes')->nullable();
            // Overtime from the clock (worked − working hours); it counts only once approved on the sheet.
            $table->integer('suggested_overtime_minutes')->default(0);
            $table->integer('overtime_minutes')->default(0);
            $table->foreignUuid('leave_request_id')->nullable()->constrained()->nullOnDelete();
            $table->string('source', 10);
            $table->string('note', 255)->nullable();
            $table->foreignUuid('marked_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->unique(['employee_id', 'date']);
            $table->index(['organization_id', 'branch_id', 'date']);
            $table->index('leave_request_id');
        });

        $checks = [
            'hr_settings' => [
                'hr_settings_numbers_check' => 'work_hours_per_day > 0 AND work_hours_per_day <= 24 AND earned_leave_days_per > 0',
            ],
            'employees' => [
                'employees_gender_check' => "gender IS NULL OR gender IN ('male', 'female', 'other')",
                'employees_employment_type_check' => "employment_type IN ('permanent', 'probation', 'contract', 'part_time', 'daily')",
                'employees_status_check' => "status IN ('active', 'on_leave', 'resigned', 'terminated')",
                'employees_payment_method_check' => "payment_method IN ('cash', 'bank', 'mobile')",
                'employees_left_check' => "(status IN ('resigned', 'terminated')) = (left_on IS NOT NULL)",
            ],
            'leave_types' => [
                'leave_types_accrual_check' => "accrual IN ('fixed', 'earned')",
                'leave_types_days_check' => '(days_per_year IS NULL OR days_per_year >= 0) AND (carry_forward_max IS NULL OR carry_forward_max >= 0)',
            ],
            'leave_requests' => [
                'leave_requests_status_check' => "status IN ('pending', 'approved', 'rejected', 'cancelled')",
                'leave_requests_dates_check' => 'ends_on >= starts_on AND days > 0 AND (NOT half_day OR starts_on = ends_on)',
            ],
            'attendance_days' => [
                'attendance_days_status_check' => "status IN ('present', 'absent', 'late', 'half_day', 'leave', 'holiday', 'weekly_off')",
                'attendance_days_source_check' => "source IN ('sheet', 'clock', 'leave', 'system')",
                'attendance_days_minutes_check' => 'overtime_minutes >= 0 AND suggested_overtime_minutes >= 0 AND (worked_minutes IS NULL OR worked_minutes >= 0)',
                'attendance_days_clock_check' => 'clock_out_at IS NULL OR (clock_in_at IS NOT NULL AND clock_out_at >= clock_in_at)',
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
        Schema::dropIfExists('attendance_days');
        Schema::dropIfExists('leave_requests');
        Schema::dropIfExists('leave_types');
        Schema::dropIfExists('holidays');
        Schema::dropIfExists('employees');
        Schema::dropIfExists('designations');
        Schema::dropIfExists('departments');
        Schema::dropIfExists('hr_branch_settings');
        Schema::dropIfExists('hr_settings');
    }
};
