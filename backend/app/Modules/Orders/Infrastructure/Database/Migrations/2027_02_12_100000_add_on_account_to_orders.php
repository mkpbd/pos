<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * CT3: orders bought on credit (`payment_method` = on_account).
 * - `credit_days`: the member's days to pay when they ordered; `due_date`: the pay-by day, set
 *   at delivery, when the total becomes owed.
 * - `credited_total`: what returns took off that debt (the rest of a refund is paid out:
 *   `refunded_total`); on a return, its part of `refund_amount`. A refund taken off the debt in
 *   full has no refund method.
 *
 * Manual SQL (PostgreSQL), in one transaction:
 *   ALTER TABLE orders
 *     ADD COLUMN credit_days smallint NULL,
 *     ADD COLUMN due_date date NULL,
 *     ADD COLUMN credited_total numeric(18, 2) NOT NULL DEFAULT 0;
 *   ALTER TABLE order_returns ADD COLUMN credited_total numeric(18, 2) NOT NULL DEFAULT 0;
 *   then the statements of up() below, as written (returnRules('… OR credited_total = refund_amount')).
 * The new checks are true for every existing row: none is on account, all credited_total are 0.
 *
 * Rollback refuses while orders on account exist: what their members owe would be lost.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            $table->unsignedSmallInteger('credit_days')->nullable();
            $table->date('due_date')->nullable();
            $table->decimal('credited_total', 18, 2)->default(0);
        });
        Schema::table('order_returns', function (Blueprint $table) {
            $table->decimal('credited_total', 18, 2)->default(0);
        });
        if (DB::getDriverName() !== 'pgsql') {
            return;
        }

        DB::statement('ALTER TABLE orders DROP CONSTRAINT orders_refunded_total_check');
        DB::statement(<<<'SQL'
            ALTER TABLE orders ADD CONSTRAINT orders_refunded_total_check CHECK (
                refunded_total >= 0 AND credited_total >= 0
                AND CASE WHEN payment_method = 'on_account' THEN refunded_total + credited_total <= total
                    ELSE refunded_total <= paid_total AND credited_total = 0 END
            )
        SQL);
        DB::statement(<<<'SQL'
            ALTER TABLE orders ADD CONSTRAINT orders_on_account_check CHECK (
                payment_method <> 'on_account'
                OR (customer_id IS NOT NULL AND credit_days IS NOT NULL AND paid_total = 0 AND (status <> 'delivered' OR due_date IS NOT NULL))
            )
        SQL);
        DB::statement('ALTER TABLE order_returns DROP CONSTRAINT order_returns_rules_check');
        DB::statement(self::returnRules('(refund_method IS NOT NULL OR credited_total = refund_amount)'));
        DB::statement('ALTER TABLE order_returns ADD CONSTRAINT order_returns_credited_total_check CHECK (credited_total >= 0 AND credited_total <= refund_amount)');
        // What members owe and hold, read on every credit decision.
        DB::statement("CREATE INDEX orders_on_account_index ON orders (customer_id, status) WHERE payment_method = 'on_account'");
    }

    public function down(): void
    {
        if (DB::table('orders')->where('payment_method', 'on_account')->exists()) {
            throw new RuntimeException('Orders on account exist; rolling back would lose what their customers owe.');
        }
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('DROP INDEX IF EXISTS orders_on_account_index');
            DB::statement('ALTER TABLE order_returns DROP CONSTRAINT order_returns_credited_total_check');
            DB::statement('ALTER TABLE order_returns DROP CONSTRAINT order_returns_rules_check');
            DB::statement(self::returnRules('refund_method IS NOT NULL'));
            DB::statement('ALTER TABLE orders DROP CONSTRAINT orders_on_account_check');
            DB::statement('ALTER TABLE orders DROP CONSTRAINT orders_refunded_total_check');
            DB::statement('ALTER TABLE orders ADD CONSTRAINT orders_refunded_total_check CHECK (refunded_total >= 0 AND refunded_total <= paid_total)');
        }
        Schema::table('order_returns', fn (Blueprint $table) => $table->dropColumn('credited_total'));
        Schema::table('orders', fn (Blueprint $table) => $table->dropColumn(['credit_days', 'due_date', 'credited_total']));
    }

    /** order_returns_rules_check as in 2026_11_01_130100, with the given rule for the refund method. */
    private static function returnRules(string $refundMethod): string
    {
        return <<<SQL
            ALTER TABLE order_returns ADD CONSTRAINT order_returns_rules_check CHECK (
                status IN ('requested', 'approved', 'received', 'refunded', 'rejected', 'cancelled')
                AND reason_code IN ('damaged', 'wrong_item', 'not_as_described', 'changed_mind', 'other')
                AND requested_by IN ('customer', 'staff')
                AND (refund_method IS NULL OR refund_method IN ('cash', 'bank_transfer', 'mobile_banking'))
                AND items_amount >= 0 AND shipping_refund >= 0
                AND refund_amount = items_amount + shipping_refund
                AND (status <> 'refunded' OR ({$refundMethod} AND refunded_at IS NOT NULL))
                AND (status <> 'rejected' OR (rejection_reason IS NOT NULL AND rejected_at IS NOT NULL))
                AND (status <> 'cancelled' OR cancelled_at IS NOT NULL)
                AND (status NOT IN ('approved', 'received', 'refunded') OR approved_at IS NOT NULL)
                AND (status NOT IN ('received', 'refunded') OR received_at IS NOT NULL)
            )
        SQL;
    }
};
