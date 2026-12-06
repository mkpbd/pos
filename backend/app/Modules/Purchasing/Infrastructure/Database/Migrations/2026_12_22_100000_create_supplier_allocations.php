<?php

use App\Modules\Purchasing\Application\Actions\BackfillSupplierAllocations;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * SC4a: supplier bills paid bill by bill. `supplier_allocations` says which credit (payment,
 * purchase return, opening advance) settles how much of which bill (goods receipt, receipt
 * charge, landed cost voucher, refund, opening balance); the supplier balance is unchanged.
 * The opening balance has no document id (one per supplier). `alert_runs` gains the kind
 * `supplier_bills_due` (the daily "Supplier bills due" alert).
 *
 * Backfill (data, idempotent, audited as a system action): every supplier's existing credits
 * settle its existing bills oldest due date first (BackfillSupplierAllocations).
 *
 * Manual SQL (PostgreSQL):
 *   CREATE TABLE supplier_allocations (
 *     id uuid PRIMARY KEY,
 *     organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
 *     supplier_id uuid NOT NULL REFERENCES suppliers (id) ON DELETE RESTRICT,
 *     credit_type varchar(30) NOT NULL, credit_id uuid NULL,
 *     debit_type varchar(30) NOT NULL, debit_id uuid NULL,
 *     amount numeric(18, 2) NOT NULL,
 *     allocated_on date NOT NULL,
 *     created_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *     created_at timestamptz NULL);
 *   CREATE INDEX … (organization_id, supplier_id), (organization_id, credit_type, credit_id), (organization_id, debit_type, debit_id);
 *   ALTER TABLE supplier_allocations ADD CONSTRAINT supplier_allocations_credit_type_check
 *     CHECK (credit_type IN ('payment', 'purchase_return', 'opening_balance'));
 *   ALTER TABLE supplier_allocations ADD CONSTRAINT supplier_allocations_debit_type_check
 *     CHECK (debit_type IN ('goods_receipt', 'receipt_charge', 'landed_cost_voucher', 'opening_balance', 'refund'));
 *   ALTER TABLE supplier_allocations ADD CONSTRAINT supplier_allocations_credit_id_check
 *     CHECK ((credit_type = 'opening_balance') = (credit_id IS NULL));
 *   ALTER TABLE supplier_allocations ADD CONSTRAINT supplier_allocations_debit_id_check
 *     CHECK ((debit_type = 'opening_balance') = (debit_id IS NULL));
 *   ALTER TABLE supplier_allocations ADD CONSTRAINT supplier_allocations_amount_check CHECK (amount > 0);
 *   ALTER TABLE alert_runs DROP CONSTRAINT alert_runs_kind_check, ADD CONSTRAINT alert_runs_kind_check
 *     CHECK (kind IN ('daily_summary', 'expiry_alert', 'register_open', 'due_reminders', 'supplier_bills_due'));
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('supplier_allocations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('supplier_id')->constrained()->restrictOnDelete();
            $table->string('credit_type', 30);
            $table->uuid('credit_id')->nullable();
            $table->string('debit_type', 30);
            $table->uuid('debit_id')->nullable();
            $table->decimal('amount', 18, 2);
            $table->date('allocated_on');
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('created_at')->nullable();

            $table->index(['organization_id', 'supplier_id']);
            $table->index(['organization_id', 'credit_type', 'credit_id']);
            $table->index(['organization_id', 'debit_type', 'debit_id']);
        });

        DB::statement("ALTER TABLE supplier_allocations ADD CONSTRAINT supplier_allocations_credit_type_check CHECK (credit_type IN ('payment', 'purchase_return', 'opening_balance'))");
        DB::statement("ALTER TABLE supplier_allocations ADD CONSTRAINT supplier_allocations_debit_type_check CHECK (debit_type IN ('goods_receipt', 'receipt_charge', 'landed_cost_voucher', 'opening_balance', 'refund'))");
        DB::statement("ALTER TABLE supplier_allocations ADD CONSTRAINT supplier_allocations_credit_id_check CHECK ((credit_type = 'opening_balance') = (credit_id IS NULL))");
        DB::statement("ALTER TABLE supplier_allocations ADD CONSTRAINT supplier_allocations_debit_id_check CHECK ((debit_type = 'opening_balance') = (debit_id IS NULL))");
        DB::statement('ALTER TABLE supplier_allocations ADD CONSTRAINT supplier_allocations_amount_check CHECK (amount > 0)');

        DB::statement('ALTER TABLE alert_runs DROP CONSTRAINT IF EXISTS alert_runs_kind_check');
        DB::statement("ALTER TABLE alert_runs ADD CONSTRAINT alert_runs_kind_check CHECK (kind IN ('daily_summary', 'expiry_alert', 'register_open', 'due_reminders', 'supplier_bills_due'))");

        // The backfill reads bills through SupplierBills, which filters goods_receipts.status (added by
        // 2026_12_24_100000_add_receipt_quality_check). Until that column exists, that migration runs the backfill.
        if (Schema::hasColumn('goods_receipts', 'status')) {
            app(BackfillSupplierAllocations::class)->run();
        }
    }

    public function down(): void
    {
        DB::table('alert_runs')->where('kind', 'supplier_bills_due')->delete();
        DB::statement('ALTER TABLE alert_runs DROP CONSTRAINT IF EXISTS alert_runs_kind_check');
        DB::statement("ALTER TABLE alert_runs ADD CONSTRAINT alert_runs_kind_check CHECK (kind IN ('daily_summary', 'expiry_alert', 'register_open', 'due_reminders'))");
        Schema::dropIfExists('supplier_allocations');
    }
};
