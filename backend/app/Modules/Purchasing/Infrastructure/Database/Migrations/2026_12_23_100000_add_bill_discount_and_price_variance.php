<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * SC4b: whole-bill discount on goods receipts (spread over the lines), the receipt ↔ purchase
 * order price check (variance per line, approval on the receipt) and its tolerance setting.
 * Additive; existing rows get no discount and no variance (null).
 *
 * Manual SQL (PostgreSQL):
 *   ALTER TABLE goods_receipts
 *     ADD COLUMN bill_discount_type varchar(10) NULL,
 *     ADD COLUMN bill_discount_value numeric(18,4) NULL,
 *     ADD COLUMN bill_discount_total numeric(18,2) NOT NULL DEFAULT 0,
 *     ADD COLUMN variance_approved_by uuid NULL REFERENCES users(id) ON DELETE SET NULL,
 *     ADD COLUMN variance_approved_at timestamptz NULL;
 *   ALTER TABLE goods_receipt_lines
 *     ADD COLUMN bill_discount_amount numeric(18,2) NOT NULL DEFAULT 0,
 *     ADD COLUMN ordered_unit_cost numeric(18,4) NULL,
 *     ADD COLUMN price_variance_percent numeric(9,2) NULL;
 *   ALTER TABLE purchase_approval_settings ADD COLUMN price_tolerance_percent numeric(5,2) NOT NULL DEFAULT 2.00;
 *   ALTER TABLE goods_receipts ADD CONSTRAINT goods_receipts_bill_discount_check
 *     CHECK ((bill_discount_type IS NULL OR bill_discount_type IN ('amount', 'percent')) AND bill_discount_total >= 0);
 *   ALTER TABLE goods_receipt_lines ADD CONSTRAINT goods_receipt_lines_bill_discount_check CHECK (bill_discount_amount >= 0);
 *   ALTER TABLE purchase_approval_settings ADD CONSTRAINT purchase_approval_settings_price_tolerance_check
 *     CHECK (price_tolerance_percent >= 0 AND price_tolerance_percent <= 100);
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('goods_receipts', function (Blueprint $table) {
            $table->string('bill_discount_type', 10)->nullable();
            $table->decimal('bill_discount_value', 18, 4)->nullable();
            $table->decimal('bill_discount_total', 18, 2)->default(0);
            $table->foreignUuid('variance_approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('variance_approved_at')->nullable();
        });

        Schema::table('goods_receipt_lines', function (Blueprint $table) {
            $table->decimal('bill_discount_amount', 18, 2)->default(0);
            $table->decimal('ordered_unit_cost', 18, 4)->nullable();
            $table->decimal('price_variance_percent', 9, 2)->nullable();
        });

        Schema::table('purchase_approval_settings', function (Blueprint $table) {
            $table->decimal('price_tolerance_percent', 5, 2)->default(2);
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::unprepared(<<<'SQL'
                ALTER TABLE goods_receipts ADD CONSTRAINT goods_receipts_bill_discount_check
                    CHECK ((bill_discount_type IS NULL OR bill_discount_type IN ('amount', 'percent')) AND bill_discount_total >= 0);
                ALTER TABLE goods_receipt_lines ADD CONSTRAINT goods_receipt_lines_bill_discount_check CHECK (bill_discount_amount >= 0);
                ALTER TABLE purchase_approval_settings ADD CONSTRAINT purchase_approval_settings_price_tolerance_check
                    CHECK (price_tolerance_percent >= 0 AND price_tolerance_percent <= 100);
            SQL);
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::unprepared(<<<'SQL'
                ALTER TABLE purchase_approval_settings DROP CONSTRAINT IF EXISTS purchase_approval_settings_price_tolerance_check;
                ALTER TABLE goods_receipt_lines DROP CONSTRAINT IF EXISTS goods_receipt_lines_bill_discount_check;
                ALTER TABLE goods_receipts DROP CONSTRAINT IF EXISTS goods_receipts_bill_discount_check;
            SQL);
        }
        Schema::table('purchase_approval_settings', function (Blueprint $table) {
            $table->dropColumn('price_tolerance_percent');
        });
        Schema::table('goods_receipt_lines', function (Blueprint $table) {
            $table->dropColumn(['bill_discount_amount', 'ordered_unit_cost', 'price_variance_percent']);
        });
        Schema::table('goods_receipts', function (Blueprint $table) {
            $table->dropConstrainedForeignId('variance_approved_by');
            $table->dropColumn(['bill_discount_type', 'bill_discount_value', 'bill_discount_total', 'variance_approved_at']);
        });
    }
};
