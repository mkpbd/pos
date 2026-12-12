<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * LAY1: layaways — goods set aside for a customer against deposits, picked up when paid off.
 *
 * - `layaway_settings` — one row per organization.
 * - `layaways` — the document (prices locked when it is made); `layaway_lines` its goods with the
 *   stock batches set aside; `layaway_payments` its deposits, refunds and forfeit (append-only).
 * - The pickup sale is paid partly by the `layaway` tender (sale_payments), its lines carry the
 *   `layaway` price source; the daily reminder claims the `layaway_due` alert kind and sends the
 *   `layaway_due` SMS purpose.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('layaway_settings', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->unique()->constrained()->cascadeOnDelete();
            $table->boolean('is_enabled')->default(true);
            $table->unsignedSmallInteger('min_deposit_percent')->default(20);
            $table->unsignedSmallInteger('max_days')->default(30);
            $table->unsignedSmallInteger('forfeit_percent')->default(0);
            $table->unsignedSmallInteger('reminder_days')->default(3);
            $table->timestampsTz();
        });

        Schema::create('layaways', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('branch_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('store_id')->constrained()->restrictOnDelete();
            $table->string('number', 40);
            $table->string('status', 20)->default('open');
            $table->foreignUuid('customer_id')->constrained()->restrictOnDelete();
            $table->char('currency', 3);
            $table->string('tax_mode', 20);
            $table->decimal('subtotal', 18, 2);
            $table->decimal('item_discount_total', 18, 2)->default(0);
            $table->decimal('invoice_discount_total', 18, 2)->default(0);
            $table->decimal('tax_total', 18, 2)->default(0);
            $table->decimal('total', 18, 2);
            $table->decimal('deposit_total', 18, 2)->default(0);
            $table->decimal('refund_total', 18, 2)->default(0);
            $table->decimal('forfeit_total', 18, 2)->default(0);
            $table->date('due_date');
            $table->string('notes', 500)->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('completed_sale_id')->nullable()->constrained('sales')->nullOnDelete();
            $table->timestampTz('completed_at')->nullable();
            $table->timestampTz('cancelled_at')->nullable();
            $table->foreignUuid('cancelled_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('cancellation_reason', 500)->nullable();
            $table->timestampsTz();

            $table->unique(['organization_id', 'number']);
            $table->index(['organization_id', 'branch_id', 'status', 'due_date']);
            $table->index(['organization_id', 'customer_id', 'status']);
        });

        Schema::create('layaway_lines', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('layaway_id')->constrained()->cascadeOnDelete();
            $table->unsignedSmallInteger('position');
            $table->foreignUuid('variant_id')->constrained('product_variants')->restrictOnDelete();
            $table->string('product_name', 200);
            $table->string('variant_name', 200)->nullable();
            $table->string('sku', 100)->nullable();
            $table->string('unit_code', 20)->nullable();
            $table->decimal('quantity', 15, 3);
            $table->decimal('unit_price', 18, 2);
            $table->string('price_source', 20);
            $table->decimal('line_subtotal', 18, 2);
            $table->decimal('discount_amount', 18, 2)->default(0);
            $table->decimal('tax_rate', 8, 4)->default(0);
            $table->decimal('tax_amount', 18, 2)->default(0);
            $table->decimal('line_total', 18, 2);
            $table->boolean('track_stock')->default(true);
            $table->decimal('unit_cost', 18, 4)->nullable();
            /** [{batch_id, quantity, unit_cost}]: what was set aside, to put back on cancel / sale. */
            $table->json('stock_allocations')->nullable();
            $table->timestampsTz();

            $table->unique(['layaway_id', 'position']);
        });

        Schema::create('layaway_payments', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('layaway_id')->constrained()->cascadeOnDelete();
            $table->string('kind', 10);
            $table->string('method', 20)->nullable();
            $table->string('wallet', 20)->nullable();
            $table->decimal('amount', 18, 2);
            $table->string('reference', 100)->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('created_at');

            $table->index(['layaway_id', 'kind']);
            $table->index(['organization_id', 'created_at']);
        });

        if (DB::getDriverName() !== 'pgsql') {
            return;
        }

        DB::unprepared(<<<'SQL'
            ALTER TABLE layaway_settings ADD CONSTRAINT layaway_settings_percent_check
                CHECK (min_deposit_percent BETWEEN 0 AND 100 AND forfeit_percent BETWEEN 0 AND 100 AND max_days BETWEEN 1 AND 365 AND reminder_days BETWEEN 0 AND 60);
            ALTER TABLE layaways ADD CONSTRAINT layaways_status_check CHECK (status IN ('open', 'completed', 'cancelled'));
            ALTER TABLE layaways ADD CONSTRAINT layaways_amounts_check
                CHECK (total >= 0 AND deposit_total >= 0 AND deposit_total <= total AND refund_total >= 0 AND forfeit_total >= 0 AND refund_total + forfeit_total <= deposit_total);
            ALTER TABLE layaway_lines ADD CONSTRAINT layaway_lines_quantity_check CHECK (quantity > 0);
            ALTER TABLE layaway_payments ADD CONSTRAINT layaway_payments_kind_check CHECK (kind IN ('deposit', 'refund', 'forfeit'));
            ALTER TABLE layaway_payments ADD CONSTRAINT layaway_payments_method_check
                CHECK ((kind = 'forfeit') = (method IS NULL) AND (method IS NULL OR method IN ('cash', 'card', 'mobile_banking', 'bank_transfer', 'cheque')));
            ALTER TABLE layaway_payments ADD CONSTRAINT layaway_payments_amount_check CHECK (amount > 0);

            ALTER TABLE sale_payments DROP CONSTRAINT IF EXISTS sale_payments_method_check;
            ALTER TABLE sale_payments ADD CONSTRAINT sale_payments_method_check
                CHECK (method IN ('cash', 'card', 'mobile_banking', 'bank_transfer', 'cheque', 'loyalty_points', 'store_credit', 'gift_card', 'exchange', 'layaway'));
            ALTER TABLE sale_lines DROP CONSTRAINT IF EXISTS sale_lines_price_source_check;
            ALTER TABLE sale_lines ADD CONSTRAINT sale_lines_price_source_check
                CHECK (price_source IN ('catalog', 'wholesale', 'tier', 'pack', 'override', 'open', 'layaway')
                    AND promotion_discount >= 0 AND promotion_discount <= discount_amount);
            ALTER TABLE alert_runs DROP CONSTRAINT IF EXISTS alert_runs_kind_check;
            ALTER TABLE alert_runs ADD CONSTRAINT alert_runs_kind_check CHECK (kind IN ('daily_summary', 'expiry_alert', 'register_open',
                'due_reminders', 'supplier_bills_due', 'purchase_orders_overdue', 'write_offs_pending', 'loyalty_expiry', 'loyalty_birthday', 'layaway_due'));
            ALTER TABLE sms_messages DROP CONSTRAINT IF EXISTS sms_messages_purpose_check;
            ALTER TABLE sms_messages ADD CONSTRAINT sms_messages_purpose_check
                CHECK (purpose IN ('otp', 'order_placed', 'order_confirmed', 'order_shipped', 'order_delivered', 'order_cancelled', 'test', 'sale_receipt', 'due_reminder', 'cart_reminder', 'batch_recall', 'birthday_points', 'layaway_due'));

            CREATE OR REPLACE FUNCTION prevent_layaway_payment_mutation() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'layaway_payments is append-only';
            END;
            $$ LANGUAGE plpgsql;
            CREATE TRIGGER layaway_payments_append_only BEFORE UPDATE OR DELETE ON layaway_payments
                FOR EACH ROW EXECUTE FUNCTION prevent_layaway_payment_mutation();
        SQL);
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            // NOT VALID: sales already made from layaways keep their rows.
            DB::unprepared(<<<'SQL'
                DROP TRIGGER IF EXISTS layaway_payments_append_only ON layaway_payments;
                DROP FUNCTION IF EXISTS prevent_layaway_payment_mutation();
                ALTER TABLE sale_payments DROP CONSTRAINT IF EXISTS sale_payments_method_check;
                ALTER TABLE sale_payments ADD CONSTRAINT sale_payments_method_check
                    CHECK (method IN ('cash', 'card', 'mobile_banking', 'bank_transfer', 'cheque', 'loyalty_points', 'store_credit', 'gift_card', 'exchange')) NOT VALID;
                ALTER TABLE sale_lines DROP CONSTRAINT IF EXISTS sale_lines_price_source_check;
                ALTER TABLE sale_lines ADD CONSTRAINT sale_lines_price_source_check
                    CHECK (price_source IN ('catalog', 'wholesale', 'tier', 'pack', 'override', 'open')
                        AND promotion_discount >= 0 AND promotion_discount <= discount_amount) NOT VALID;
                ALTER TABLE alert_runs DROP CONSTRAINT IF EXISTS alert_runs_kind_check;
                ALTER TABLE alert_runs ADD CONSTRAINT alert_runs_kind_check CHECK (kind IN ('daily_summary', 'expiry_alert', 'register_open',
                    'due_reminders', 'supplier_bills_due', 'purchase_orders_overdue', 'write_offs_pending', 'loyalty_expiry', 'loyalty_birthday')) NOT VALID;
                ALTER TABLE sms_messages DROP CONSTRAINT IF EXISTS sms_messages_purpose_check;
                ALTER TABLE sms_messages ADD CONSTRAINT sms_messages_purpose_check
                    CHECK (purpose IN ('otp', 'order_placed', 'order_confirmed', 'order_shipped', 'order_delivered', 'order_cancelled', 'test', 'sale_receipt', 'due_reminder', 'cart_reminder', 'batch_recall', 'birthday_points')) NOT VALID;
            SQL);
        }

        Schema::dropIfExists('layaway_payments');
        Schema::dropIfExists('layaway_lines');
        Schema::dropIfExists('layaways');
        Schema::dropIfExists('layaway_settings');
    }
};
