<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * TM1: cash rounding and bank tenders at the till.
 *
 *   sales.rounding_total numeric(18,2) not null default 0 — what the cash total was rounded by
 *     (payable = total + rounding_total; 0 unless the shop rounds cash and the sale was paid in cash).
 *   sale_payments.method may be bank_transfer / cheque (the reference carries the transfer id / cheque number).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sales', function (Blueprint $table) {
            $table->decimal('rounding_total', 18, 2)->default(0)->after('total');
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::unprepared(<<<'SQL'
                ALTER TABLE sale_payments DROP CONSTRAINT IF EXISTS sale_payments_method_check;
                ALTER TABLE sale_payments ADD CONSTRAINT sale_payments_method_check
                    CHECK (method IN ('cash', 'card', 'mobile_banking', 'bank_transfer', 'cheque', 'loyalty_points', 'store_credit', 'gift_card', 'exchange'));
            SQL);
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::unprepared(<<<'SQL'
                ALTER TABLE sale_payments DROP CONSTRAINT IF EXISTS sale_payments_method_check;
                ALTER TABLE sale_payments ADD CONSTRAINT sale_payments_method_check
                    CHECK (method IN ('cash', 'card', 'mobile_banking', 'loyalty_points', 'store_credit', 'gift_card', 'exchange'));
            SQL);
        }

        Schema::table('sales', function (Blueprint $table) {
            $table->dropColumn('rounding_total');
        });
    }
};
