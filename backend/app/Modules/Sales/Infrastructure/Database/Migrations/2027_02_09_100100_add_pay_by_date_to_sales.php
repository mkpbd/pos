<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * CT1: the day a credit sale must be paid by (the organization's day; null = paid in full, or
 * sold on credit before CT1: no pay-by date, so never overdue) and who let it pass the
 * customer's credit terms.
 *
 * Manual SQL (PostgreSQL):
 *   ALTER TABLE sales
 *     ADD COLUMN due_date date NULL,
 *     ADD COLUMN credit_approved_by uuid NULL REFERENCES users (id) ON DELETE SET NULL;
 *   CREATE INDEX sales_open_credit_index ON sales (customer_id, due_date) WHERE due_total > 0 AND status = 'completed';
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sales', function (Blueprint $table) {
            $table->date('due_date')->nullable()->after('due_total');
            $table->foreignUuid('credit_approved_by')->nullable()->constrained('users')->nullOnDelete();
        });
        if (DB::getDriverName() === 'pgsql') {
            DB::statement("CREATE INDEX sales_open_credit_index ON sales (customer_id, due_date) WHERE due_total > 0 AND status = 'completed'");
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('DROP INDEX IF EXISTS sales_open_credit_index');
        }
        Schema::table('sales', function (Blueprint $table) {
            $table->dropConstrainedForeignId('credit_approved_by');
            $table->dropColumn('due_date');
        });
    }
};
