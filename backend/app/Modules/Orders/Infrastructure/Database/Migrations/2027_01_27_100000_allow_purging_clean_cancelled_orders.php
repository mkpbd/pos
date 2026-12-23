<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * WO1: a cancelled web order with no money, parcel, return, points or coupon behind it (a test or
 * fake order) may be deleted for good (DeleteOrderPermanently). Its rows are append-only, so the
 * two trigger functions also let a DELETE through while the purge has set
 * `pos.order_purge = 'on'` (SET LOCAL, inside its transaction). UPDATE stays refused everywhere,
 * and nothing else sets the flag. No table or column changes.
 *
 * Manual SQL (PostgreSQL):
 *   CREATE OR REPLACE FUNCTION prevent_order_detail_mutation() RETURNS trigger AS $$
 *   BEGIN
 *       IF TG_OP = 'DELETE' AND current_setting('pos.order_purge', true) = 'on' THEN RETURN OLD; END IF;
 *       RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
 *   END; $$ LANGUAGE plpgsql;
 *   CREATE OR REPLACE FUNCTION prevent_order_content_mutation() RETURNS trigger AS $$
 *   BEGIN
 *       IF TG_OP = 'DELETE' AND (current_setting('pos.order_edit', true) = 'on' OR current_setting('pos.order_purge', true) = 'on') THEN RETURN OLD; END IF;
 *       RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
 *   END; $$ LANGUAGE plpgsql;
 * Rollback: the same two functions without the `pos.order_purge` test (as in 2026_10_31_190300 and 2026_12_05_100000).
 */
return new class extends Migration
{
    public function up(): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            return;
        }
        DB::unprepared(<<<'SQL'
            CREATE OR REPLACE FUNCTION prevent_order_detail_mutation() RETURNS trigger AS $$
            BEGIN
                IF TG_OP = 'DELETE' AND current_setting('pos.order_purge', true) = 'on' THEN
                    RETURN OLD;
                END IF;
                RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
            END;
            $$ LANGUAGE plpgsql;

            CREATE OR REPLACE FUNCTION prevent_order_content_mutation() RETURNS trigger AS $$
            BEGIN
                IF TG_OP = 'DELETE' AND (current_setting('pos.order_edit', true) = 'on' OR current_setting('pos.order_purge', true) = 'on') THEN
                    RETURN OLD;
                END IF;
                RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
            END;
            $$ LANGUAGE plpgsql;
        SQL);
    }

    public function down(): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            return;
        }
        DB::unprepared(<<<'SQL'
            CREATE OR REPLACE FUNCTION prevent_order_detail_mutation() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
            END;
            $$ LANGUAGE plpgsql;

            CREATE OR REPLACE FUNCTION prevent_order_content_mutation() RETURNS trigger AS $$
            BEGIN
                IF TG_OP = 'DELETE' AND current_setting('pos.order_edit', true) = 'on' THEN
                    RETURN OLD;
                END IF;
                RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
            END;
            $$ LANGUAGE plpgsql;
        SQL);
    }
};
