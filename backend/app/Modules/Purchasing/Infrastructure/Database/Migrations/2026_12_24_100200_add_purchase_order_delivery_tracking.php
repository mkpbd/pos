<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * SC5: late-delivery tracking on purchase orders.
 * - purchase_orders.original_expected_date: the first promised date, set the first time the
 *   expected date is changed (supplier performance judges on-time against it). Nullable; no backfill.
 * - purchase_order_expected_date_changes: every change of the expected date with its reason.
 * - purchase_order_follow_ups: notes on chasing the supplier (kind `note`) and reminder e-mails
 *   (kind `reminder`), with an optional next follow-up day.
 * Both tables are append-only (the SC2 procurement history trigger function). `alert_runs`
 * gains the kind `purchase_orders_overdue` (the daily "Overdue purchase orders" alert).
 *
 * Manual SQL (PostgreSQL), after 2026_11_07_100000 (prevent_procurement_history_mutation):
 *   ALTER TABLE purchase_orders ADD COLUMN original_expected_date date NULL;
 *   CREATE TABLE purchase_order_expected_date_changes (
 *     id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
 *     purchase_order_id uuid NOT NULL REFERENCES purchase_orders (id) ON DELETE RESTRICT,
 *     from_date date NULL, to_date date NOT NULL, reason varchar(500) NOT NULL,
 *     actor_user_id uuid NULL REFERENCES users (id) ON DELETE SET NULL, created_at timestamptz NOT NULL);
 *   CREATE INDEX ON purchase_order_expected_date_changes (purchase_order_id, created_at);
 *   CREATE TABLE purchase_order_follow_ups (
 *     id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
 *     purchase_order_id uuid NOT NULL REFERENCES purchase_orders (id) ON DELETE RESTRICT,
 *     kind varchar(20) NOT NULL CHECK (kind IN ('note', 'reminder')), note varchar(1000) NOT NULL,
 *     next_follow_up_on date NULL, created_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *     created_at timestamptz NOT NULL);
 *   CREATE INDEX ON purchase_order_follow_ups (purchase_order_id, created_at);
 *   CREATE INDEX ON purchase_order_follow_ups (organization_id, next_follow_up_on);
 *   (plus the BEFORE UPDATE OR DELETE append-only triggers below)
 *   ALTER TABLE alert_runs DROP CONSTRAINT alert_runs_kind_check, ADD CONSTRAINT alert_runs_kind_check
 *     CHECK (kind IN ('daily_summary', 'expiry_alert', 'register_open', 'due_reminders', 'supplier_bills_due', 'purchase_orders_overdue'));
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('purchase_orders', function (Blueprint $table) {
            $table->date('original_expected_date')->nullable();
        });

        Schema::create('purchase_order_expected_date_changes', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('purchase_order_id')->constrained()->restrictOnDelete();
            $table->date('from_date')->nullable();
            $table->date('to_date');
            $table->string('reason', 500);
            $table->foreignUuid('actor_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('created_at');

            $table->index(['purchase_order_id', 'created_at']);
        });

        Schema::create('purchase_order_follow_ups', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('purchase_order_id')->constrained()->restrictOnDelete();
            $table->string('kind', 20);
            $table->string('note', 1000);
            $table->date('next_follow_up_on')->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('created_at');

            $table->index(['purchase_order_id', 'created_at']);
            $table->index(['organization_id', 'next_follow_up_on']);
        });

        DB::statement("ALTER TABLE purchase_order_follow_ups ADD CONSTRAINT purchase_order_follow_ups_kind_check CHECK (kind IN ('note', 'reminder'))");
        DB::unprepared(<<<'SQL'
            CREATE TRIGGER purchase_order_expected_date_changes_append_only BEFORE UPDATE OR DELETE ON purchase_order_expected_date_changes
                FOR EACH ROW EXECUTE FUNCTION prevent_procurement_history_mutation();
            CREATE TRIGGER purchase_order_follow_ups_append_only BEFORE UPDATE OR DELETE ON purchase_order_follow_ups
                FOR EACH ROW EXECUTE FUNCTION prevent_procurement_history_mutation();
        SQL);

        DB::statement('ALTER TABLE alert_runs DROP CONSTRAINT IF EXISTS alert_runs_kind_check');
        DB::statement("ALTER TABLE alert_runs ADD CONSTRAINT alert_runs_kind_check CHECK (kind IN ('daily_summary', 'expiry_alert', 'register_open', 'due_reminders', 'supplier_bills_due', 'purchase_orders_overdue'))");
    }

    public function down(): void
    {
        DB::table('alert_runs')->where('kind', 'purchase_orders_overdue')->delete();
        DB::statement('ALTER TABLE alert_runs DROP CONSTRAINT IF EXISTS alert_runs_kind_check');
        DB::statement("ALTER TABLE alert_runs ADD CONSTRAINT alert_runs_kind_check CHECK (kind IN ('daily_summary', 'expiry_alert', 'register_open', 'due_reminders', 'supplier_bills_due'))");
        Schema::dropIfExists('purchase_order_follow_ups');
        Schema::dropIfExists('purchase_order_expected_date_changes');
        Schema::table('purchase_orders', function (Blueprint $table) {
            $table->dropColumn('original_expected_date');
        });
    }
};
