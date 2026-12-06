<?php

use App\Modules\Purchasing\Application\Actions\BackfillSupplierAllocations;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * SC5 §1: quality check at receiving. Receipt lines keep the delivered `quantity` and record the
 * rejected part (reason, note); `accepted_quantity` (generated) is what reached stock and was
 * billed. Receipts get a status: `posted` (all existing rows) or `awaiting_inspection` (two-step
 * receiving, when the organization's `inspection_required` setting is on). Additive; adding the
 * stored generated column rewrites goods_receipt_lines once.
 *
 * Manual SQL (PostgreSQL):
 *   ALTER TABLE goods_receipts ADD COLUMN status varchar(20) NOT NULL DEFAULT 'posted';
 *   CREATE INDEX goods_receipts_organization_id_status_index ON goods_receipts (organization_id, status);
 *   ALTER TABLE goods_receipt_lines
 *     ADD COLUMN rejected_quantity numeric(18,3) NOT NULL DEFAULT 0,
 *     ADD COLUMN rejection_reason varchar(20) NULL,
 *     ADD COLUMN rejection_note varchar(500) NULL;
 *   ALTER TABLE goods_receipt_lines ADD COLUMN accepted_quantity numeric(18,3) GENERATED ALWAYS AS (quantity - rejected_quantity) STORED;
 *   ALTER TABLE purchase_approval_settings ADD COLUMN inspection_required boolean NOT NULL DEFAULT false;
 *   ALTER TABLE goods_receipts ADD CONSTRAINT goods_receipts_status_check CHECK (status IN ('posted', 'awaiting_inspection'));
 *   ALTER TABLE goods_receipt_lines ADD CONSTRAINT goods_receipt_lines_rejection_check
 *     CHECK (rejected_quantity >= 0 AND rejected_quantity <= quantity
 *       AND (rejection_reason IS NULL OR rejection_reason IN ('damaged', 'expired', 'short_expiry', 'wrong_item', 'quality', 'other'))
 *       AND (rejected_quantity = 0 OR rejection_reason IS NOT NULL));
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('goods_receipts', function (Blueprint $table) {
            $table->string('status', 20)->default('posted');
            $table->index(['organization_id', 'status']);
        });

        Schema::table('goods_receipt_lines', function (Blueprint $table) {
            $table->decimal('rejected_quantity', 18, 3)->default(0);
            $table->string('rejection_reason', 20)->nullable();
            $table->string('rejection_note', 500)->nullable();
        });
        Schema::table('goods_receipt_lines', function (Blueprint $table) {
            $table->decimal('accepted_quantity', 18, 3)->storedAs('quantity - rejected_quantity');
        });

        Schema::table('purchase_approval_settings', function (Blueprint $table) {
            $table->boolean('inspection_required')->default(false);
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::unprepared(<<<'SQL'
                ALTER TABLE goods_receipts ADD CONSTRAINT goods_receipts_status_check CHECK (status IN ('posted', 'awaiting_inspection'));
                ALTER TABLE goods_receipt_lines ADD CONSTRAINT goods_receipt_lines_rejection_check
                    CHECK (rejected_quantity >= 0 AND rejected_quantity <= quantity
                        AND (rejection_reason IS NULL OR rejection_reason IN ('damaged', 'expired', 'short_expiry', 'wrong_item', 'quality', 'other'))
                        AND (rejected_quantity = 0 OR rejection_reason IS NOT NULL));
            SQL);
        }

        // SC4a's backfill (2026_12_22_100000_create_supplier_allocations) needs goods_receipts.status, so on a
        // database upgraded across both migrations it runs here. It only matches still-unallocated credits with
        // still-open bills, so a database the earlier migration already backfilled gets nothing new.
        app(BackfillSupplierAllocations::class)->run();
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::unprepared(<<<'SQL'
                ALTER TABLE goods_receipt_lines DROP CONSTRAINT IF EXISTS goods_receipt_lines_rejection_check;
                ALTER TABLE goods_receipts DROP CONSTRAINT IF EXISTS goods_receipts_status_check;
            SQL);
        }
        Schema::table('purchase_approval_settings', function (Blueprint $table) {
            $table->dropColumn('inspection_required');
        });
        Schema::table('goods_receipt_lines', function (Blueprint $table) {
            $table->dropColumn(['accepted_quantity', 'rejected_quantity', 'rejection_reason', 'rejection_note']);
        });
        Schema::table('goods_receipts', function (Blueprint $table) {
            $table->dropIndex(['organization_id', 'status']);
            $table->dropColumn('status');
        });
    }
};
