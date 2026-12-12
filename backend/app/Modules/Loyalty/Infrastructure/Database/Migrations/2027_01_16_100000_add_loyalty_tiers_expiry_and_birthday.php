<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * LOY2: points that expire (`expiry_months`, null = never), birthday points (`birthday_points`,
 * 0 = off) and tiers — a customer's tier is the highest whose `min_points` their lifetime earned
 * points reach; it adds `bonus_percent` to what every sale earns. Order and return lookups of
 * the ledger go by `order_id`.
 *
 * Manual SQL (PostgreSQL):
 *   ALTER TABLE loyalty_settings ADD COLUMN expiry_months smallint NULL, ADD COLUMN birthday_points integer NOT NULL DEFAULT 0,
 *     ADD CONSTRAINT loyalty_settings_expiry_months_check CHECK (expiry_months IS NULL OR expiry_months BETWEEN 1 AND 120),
 *     ADD CONSTRAINT loyalty_settings_birthday_points_check CHECK (birthday_points >= 0);
 *   CREATE TABLE loyalty_tiers (... see below ...);
 *   ALTER TABLE loyalty_transactions ADD COLUMN order_id uuid NULL REFERENCES orders(id) ON DELETE RESTRICT;
 *   CREATE INDEX loyalty_transactions_order_id_type_index ON loyalty_transactions (order_id, type);
 *   ALTER TABLE alert_runs DROP CONSTRAINT alert_runs_kind_check, ADD CONSTRAINT alert_runs_kind_check
 *     CHECK (kind IN ('daily_summary', 'expiry_alert', 'register_open', 'due_reminders', 'supplier_bills_due',
 *       'purchase_orders_overdue', 'write_offs_pending', 'loyalty_expiry', 'loyalty_birthday'));
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('loyalty_settings', function (Blueprint $table) {
            $table->unsignedSmallInteger('expiry_months')->nullable()->after('min_redeem_points');
            $table->unsignedInteger('birthday_points')->default(0)->after('expiry_months');
        });

        Schema::create('loyalty_tiers', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->string('name', 40);
            // Lifetime points earned from which the tier applies (0 = everyone).
            $table->unsignedBigInteger('min_points');
            // Extra points on every earn: earned × (100 + bonus_percent) / 100, rounded down.
            $table->unsignedSmallInteger('bonus_percent')->default(0);
            $table->timestampsTz();

            $table->unique(['organization_id', 'name']);
            $table->unique(['organization_id', 'min_points']);
        });

        Schema::table('loyalty_transactions', function (Blueprint $table) {
            // LOY2: points earned on a delivered web order (and taken back by its returns), as sale_id for till sales.
            $table->foreignUuid('order_id')->nullable()->after('sale_id')->constrained()->restrictOnDelete();
            $table->index(['order_id', 'type']);
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::unprepared(<<<'SQL'
                ALTER TABLE loyalty_settings ADD CONSTRAINT loyalty_settings_expiry_months_check CHECK (expiry_months IS NULL OR expiry_months BETWEEN 1 AND 120);
                ALTER TABLE loyalty_tiers ADD CONSTRAINT loyalty_tiers_bonus_percent_check CHECK (bonus_percent BETWEEN 0 AND 500);
                ALTER TABLE alert_runs DROP CONSTRAINT IF EXISTS alert_runs_kind_check;
                ALTER TABLE alert_runs ADD CONSTRAINT alert_runs_kind_check CHECK (kind IN ('daily_summary', 'expiry_alert', 'register_open',
                    'due_reminders', 'supplier_bills_due', 'purchase_orders_overdue', 'write_offs_pending', 'loyalty_expiry', 'loyalty_birthday'));
            SQL);
        }
    }

    public function down(): void
    {
        Schema::table('loyalty_transactions', function (Blueprint $table) {
            $table->dropConstrainedForeignId('order_id');
        });
        Schema::dropIfExists('loyalty_tiers');
        if (DB::getDriverName() === 'pgsql') {
            DB::unprepared(<<<'SQL'
                ALTER TABLE loyalty_settings DROP CONSTRAINT IF EXISTS loyalty_settings_expiry_months_check;
                ALTER TABLE alert_runs DROP CONSTRAINT IF EXISTS alert_runs_kind_check;
                ALTER TABLE alert_runs ADD CONSTRAINT alert_runs_kind_check CHECK (kind IN ('daily_summary', 'expiry_alert', 'register_open',
                    'due_reminders', 'supplier_bills_due', 'purchase_orders_overdue', 'write_offs_pending'));
            SQL);
        }
        Schema::table('loyalty_settings', function (Blueprint $table) {
            $table->dropColumn(['expiry_months', 'birthday_points']);
        });
    }
};
