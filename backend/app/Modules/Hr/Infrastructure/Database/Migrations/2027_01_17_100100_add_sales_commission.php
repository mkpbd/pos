<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * HR3c: sales commission — the percent of net till sales an employee earns, and what a payroll
 * line paid for it (the sales it was figured on and the percent at the time).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('employees', function (Blueprint $table) {
            $table->decimal('commission_percent', 5, 2)->nullable()->after('mobile_wallet');
        });
        Schema::table('payroll_lines', function (Blueprint $table) {
            $table->decimal('commission_sales', 18, 2)->default('0')->after('bonus');
            $table->decimal('commission_percent', 5, 2)->nullable()->after('commission_sales');
            $table->decimal('commission', 14, 2)->default('0')->after('commission_percent');
        });
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE employees ADD CONSTRAINT employees_commission_percent_check CHECK (commission_percent IS NULL OR (commission_percent >= 0 AND commission_percent <= 100))');
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_commission_percent_check');
        }
        Schema::table('payroll_lines', fn (Blueprint $table) => $table->dropColumn(['commission_sales', 'commission_percent', 'commission']));
        Schema::table('employees', fn (Blueprint $table) => $table->dropColumn('commission_percent'));
    }
};
