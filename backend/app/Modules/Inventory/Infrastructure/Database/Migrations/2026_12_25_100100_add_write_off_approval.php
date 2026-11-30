<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * SC6 §2: write-off approval. Stock adjustments get a status: `posted` (all existing rows),
 * `pending_approval` (a write-off above the organization's limit: nothing posted yet) or
 * `rejected`; who decided and when. A pending line keeps the serials it will write off.
 * replenishment_settings gains `write_off_approval_limit` (value at cost; 0 = every write-off
 * needs approval). `alert_runs` gains the kind `write_offs_pending` (the daily alert). Additive.
 *
 * Manual SQL (PostgreSQL), after 2026_12_24_100200 (alert_runs kinds):
 *   ALTER TABLE stock_adjustments
 *     ADD COLUMN status varchar(20) NOT NULL DEFAULT 'posted',
 *     ADD COLUMN approved_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *     ADD COLUMN approved_at timestamptz NULL,
 *     ADD COLUMN rejected_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *     ADD COLUMN rejected_at timestamptz NULL,
 *     ADD COLUMN rejection_reason varchar(500) NULL;
 *   ALTER TABLE stock_adjustments ADD CONSTRAINT stock_adjustments_status_check
 *     CHECK (status IN ('posted', 'pending_approval', 'rejected'));
 *   CREATE INDEX stock_adjustments_pending_index ON stock_adjustments (organization_id, created_at)
 *     WHERE status = 'pending_approval';
 *   ALTER TABLE stock_adjustment_lines ADD COLUMN serials jsonb NULL;
 *   ALTER TABLE replenishment_settings ADD COLUMN write_off_approval_limit numeric(18, 2) NOT NULL DEFAULT 5000.00;
 *   ALTER TABLE replenishment_settings ADD CONSTRAINT replenishment_settings_write_off_limit_check
 *     CHECK (write_off_approval_limit >= 0);
 *   ALTER TABLE alert_runs DROP CONSTRAINT alert_runs_kind_check, ADD CONSTRAINT alert_runs_kind_check
 *     CHECK (kind IN ('daily_summary', 'expiry_alert', 'register_open', 'due_reminders', 'supplier_bills_due',
 *       'purchase_orders_overdue', 'write_offs_pending'));
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('stock_adjustments', function (Blueprint $table) {
            $table->string('status', 20)->default('posted');
            $table->foreignUuid('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('approved_at')->nullable();
            $table->foreignUuid('rejected_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('rejected_at')->nullable();
            $table->string('rejection_reason', 500)->nullable();
        });
        Schema::table('stock_adjustment_lines', function (Blueprint $table) {
            $table->jsonb('serials')->nullable();
        });
        Schema::table('replenishment_settings', function (Blueprint $table) {
            $table->decimal('write_off_approval_limit', 18, 2)->default('5000.00');
        });

        DB::unprepared(<<<'SQL'
            ALTER TABLE stock_adjustments ADD CONSTRAINT stock_adjustments_status_check
                CHECK (status IN ('posted', 'pending_approval', 'rejected'));
            CREATE INDEX stock_adjustments_pending_index ON stock_adjustments (organization_id, created_at)
                WHERE status = 'pending_approval';
            ALTER TABLE replenishment_settings ADD CONSTRAINT replenishment_settings_write_off_limit_check
                CHECK (write_off_approval_limit >= 0);
            ALTER TABLE alert_runs DROP CONSTRAINT IF EXISTS alert_runs_kind_check;
            ALTER TABLE alert_runs ADD CONSTRAINT alert_runs_kind_check CHECK (kind IN ('daily_summary', 'expiry_alert', 'register_open',
                'due_reminders', 'supplier_bills_due', 'purchase_orders_overdue', 'write_offs_pending'));
        SQL);
    }

    public function down(): void
    {
        DB::table('alert_runs')->where('kind', 'write_offs_pending')->delete();
        DB::unprepared(<<<'SQL'
            ALTER TABLE alert_runs DROP CONSTRAINT IF EXISTS alert_runs_kind_check;
            ALTER TABLE alert_runs ADD CONSTRAINT alert_runs_kind_check CHECK (kind IN ('daily_summary', 'expiry_alert', 'register_open',
                'due_reminders', 'supplier_bills_due', 'purchase_orders_overdue'));
            ALTER TABLE replenishment_settings DROP CONSTRAINT IF EXISTS replenishment_settings_write_off_limit_check;
            DROP INDEX IF EXISTS stock_adjustments_pending_index;
            ALTER TABLE stock_adjustments DROP CONSTRAINT IF EXISTS stock_adjustments_status_check;
        SQL);
        Schema::table('replenishment_settings', function (Blueprint $table) {
            $table->dropColumn('write_off_approval_limit');
        });
        Schema::table('stock_adjustment_lines', function (Blueprint $table) {
            $table->dropColumn('serials');
        });
        Schema::table('stock_adjustments', function (Blueprint $table) {
            $table->dropConstrainedForeignId('approved_by');
            $table->dropConstrainedForeignId('rejected_by');
            $table->dropColumn(['status', 'approved_at', 'rejected_at', 'rejection_reason']);
        });
    }
};
