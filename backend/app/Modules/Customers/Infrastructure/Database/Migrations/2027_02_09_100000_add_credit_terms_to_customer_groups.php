<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * CT1: credit terms for members. A customer group may set how much each member may owe
 * (`credit_limit`, null = no credit from the group) and in how many days a credit sale must be
 * paid (`credit_days`, null = 30). A customer's own `credit_limit` is now optional: null follows
 * the group. Customers with a limit of 0 (the old default: no credit) become null; no group has
 * a limit yet, so nobody's credit changes here.
 *
 * Manual SQL (PostgreSQL):
 *   ALTER TABLE customer_groups
 *     ADD COLUMN credit_limit numeric(18,2) NULL,
 *     ADD COLUMN credit_days smallint NULL,
 *     ADD CONSTRAINT customer_groups_credit_limit_check CHECK (credit_limit IS NULL OR credit_limit >= 0),
 *     ADD CONSTRAINT customer_groups_credit_days_check CHECK (credit_days IS NULL OR credit_days BETWEEN 1 AND 365);
 *   ALTER TABLE customers ALTER COLUMN credit_limit DROP DEFAULT, ALTER COLUMN credit_limit DROP NOT NULL;
 *   UPDATE customers SET credit_limit = NULL WHERE credit_limit = 0;
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('customer_groups', function (Blueprint $table) {
            $table->decimal('credit_limit', 18, 2)->nullable()->after('discount_percent');
            $table->unsignedSmallInteger('credit_days')->nullable()->after('credit_limit');
        });
        Schema::table('customers', function (Blueprint $table) {
            $table->decimal('credit_limit', 18, 2)->nullable()->default(null)->change();
        });
        DB::table('customers')->where('credit_limit', 0)->update(['credit_limit' => null]);

        if (DB::getDriverName() === 'pgsql') {
            DB::unprepared(<<<'SQL'
                ALTER TABLE customer_groups ADD CONSTRAINT customer_groups_credit_limit_check CHECK (credit_limit IS NULL OR credit_limit >= 0);
                ALTER TABLE customer_groups ADD CONSTRAINT customer_groups_credit_days_check CHECK (credit_days IS NULL OR credit_days BETWEEN 1 AND 365);
            SQL);
        }
    }

    public function down(): void
    {
        // Members who followed their group are left without credit, as before CT1.
        DB::table('customers')->whereNull('credit_limit')->update(['credit_limit' => 0]);
        Schema::table('customers', function (Blueprint $table) {
            $table->decimal('credit_limit', 18, 2)->default(0)->nullable(false)->change();
        });
        Schema::table('customer_groups', function (Blueprint $table) {
            $table->dropColumn(['credit_limit', 'credit_days']);
        });
    }
};
