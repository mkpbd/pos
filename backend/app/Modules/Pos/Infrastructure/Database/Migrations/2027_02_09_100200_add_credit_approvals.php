<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * CT1: a manager approves a credit sale outside the customer's terms — action `credit`, bound
 * to `details.customer_id` and at most `details.due`.
 *
 * Manual SQL (PostgreSQL):
 *   ALTER TABLE pos_approvals DROP CONSTRAINT IF EXISTS pos_approvals_action_check;
 *   ALTER TABLE pos_approvals ADD CONSTRAINT pos_approvals_action_check
 *     CHECK (action IN ('price_override', 'discount', 'return', 'no_sale', 'register_close', 'credit'));
 */
return new class extends Migration
{
    public function up(): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            return;
        }

        DB::unprepared(<<<'SQL'
            ALTER TABLE pos_approvals DROP CONSTRAINT IF EXISTS pos_approvals_action_check;
            ALTER TABLE pos_approvals ADD CONSTRAINT pos_approvals_action_check
                CHECK (action IN ('price_override', 'discount', 'return', 'no_sale', 'register_close', 'credit'));
        SQL);
    }

    public function down(): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            return;
        }

        DB::unprepared(<<<'SQL'
            DELETE FROM pos_approvals WHERE action = 'credit';
            ALTER TABLE pos_approvals DROP CONSTRAINT IF EXISTS pos_approvals_action_check;
            ALTER TABLE pos_approvals ADD CONSTRAINT pos_approvals_action_check
                CHECK (action IN ('price_override', 'discount', 'return', 'no_sale', 'register_close'));
        SQL);
    }
};
