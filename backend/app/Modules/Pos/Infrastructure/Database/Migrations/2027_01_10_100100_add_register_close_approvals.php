<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * REG1: a manager approves closing a register whose variance is beyond the register's limit —
 * action `register_close`, bound to `details.session_id`.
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
                CHECK (action IN ('price_override', 'discount', 'return', 'no_sale', 'register_close'));
        SQL);
    }

    public function down(): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            return;
        }

        DB::unprepared(<<<'SQL'
            DELETE FROM pos_approvals WHERE action = 'register_close';
            ALTER TABLE pos_approvals DROP CONSTRAINT IF EXISTS pos_approvals_action_check;
            ALTER TABLE pos_approvals ADD CONSTRAINT pos_approvals_action_check
                CHECK (action IN ('price_override', 'discount', 'return', 'no_sale'));
        SQL);
    }
};
