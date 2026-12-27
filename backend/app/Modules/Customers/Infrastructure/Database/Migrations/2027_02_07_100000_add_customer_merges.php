<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * CU1c: merging duplicate customers (Customers\Application\Actions\MergeCustomers).
 *
 * `customers.merged_into_id` says which customer an archived duplicate was merged into. The rows
 * of the duplicate move to that customer. Append-only tables stay append-only: their triggers let
 * exactly one more change through, `customer_id` following a merge already recorded in
 * `customers` (every other column unchanged). Journals are not touched.
 *
 * Manual SQL (PostgreSQL), in one transaction:
 *   ALTER TABLE customers
 *       ADD COLUMN merged_into_id uuid NULL REFERENCES customers (id) ON DELETE RESTRICT,
 *       ADD COLUMN merged_at timestamptz(0) NULL;
 *   ALTER TABLE customers ADD CONSTRAINT customers_merged_check
 *       CHECK (merged_into_id IS NULL OR (merged_into_id <> id AND merged_at IS NOT NULL AND deleted_at IS NOT NULL));
 *   CREATE INDEX customers_merged_into_id_index ON customers (merged_into_id) WHERE merged_into_id IS NOT NULL;
 *   (then the CREATE OR REPLACE FUNCTION statements of up())
 * Rollback: the five trigger functions of down(). The columns stay: they are the only record of
 * where a merged customer went.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('customers', 'merged_into_id')) {
            Schema::table('customers', function (Blueprint $table) {
                $table->foreignUuid('merged_into_id')->nullable()->constrained('customers')->restrictOnDelete();
                $table->timestampTz('merged_at')->nullable();
            });
            if (DB::getDriverName() === 'pgsql') {
                DB::statement('ALTER TABLE customers ADD CONSTRAINT customers_merged_check CHECK (merged_into_id IS NULL OR (merged_into_id <> id AND merged_at IS NOT NULL AND deleted_at IS NOT NULL))');
                DB::statement('CREATE INDEX customers_merged_into_id_index ON customers (merged_into_id) WHERE merged_into_id IS NOT NULL');
            }
        }
        if (DB::getDriverName() !== 'pgsql') {
            return;
        }
        DB::unprepared(<<<'SQL'
            CREATE OR REPLACE FUNCTION follows_customer_merge(old_row jsonb, new_row jsonb) RETURNS boolean AS $$
                SELECT (new_row - 'customer_id') = (old_row - 'customer_id')
                    AND EXISTS (
                        SELECT 1 FROM customers c
                        WHERE c.id = (old_row ->> 'customer_id')::uuid
                            AND c.merged_into_id = (new_row ->> 'customer_id')::uuid
                    );
            $$ LANGUAGE sql STABLE;

            CREATE OR REPLACE FUNCTION prevent_sales_mutation() RETURNS trigger AS $$
            BEGIN
                IF TG_OP = 'UPDATE' AND follows_customer_merge(to_jsonb(OLD), to_jsonb(NEW)) THEN
                    RETURN NEW;
                END IF;
                RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
            END;
            $$ LANGUAGE plpgsql;

            CREATE OR REPLACE FUNCTION prevent_payments_mutation() RETURNS trigger AS $$
            BEGIN
                IF TG_OP = 'UPDATE' AND follows_customer_merge(to_jsonb(OLD), to_jsonb(NEW)) THEN
                    RETURN NEW;
                END IF;
                RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
            END;
            $$ LANGUAGE plpgsql;

            CREATE OR REPLACE FUNCTION prevent_store_credit_mutation() RETURNS trigger AS $$
            BEGIN
                IF TG_OP = 'UPDATE' AND follows_customer_merge(to_jsonb(OLD), to_jsonb(NEW)) THEN
                    RETURN NEW;
                END IF;
                RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
            END;
            $$ LANGUAGE plpgsql;

            CREATE OR REPLACE FUNCTION prevent_loyalty_mutation() RETURNS trigger AS $$
            BEGIN
                IF TG_OP = 'UPDATE' AND current_setting('pos.order_purge', true) = 'on'
                    AND (to_jsonb(NEW) ->> 'order_id') IS NULL
                    AND (to_jsonb(NEW) - 'order_id') = (to_jsonb(OLD) - 'order_id') THEN
                    RETURN NEW;
                END IF;
                IF TG_OP = 'UPDATE' AND follows_customer_merge(to_jsonb(OLD), to_jsonb(NEW)) THEN
                    RETURN NEW;
                END IF;
                RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
            END;
            $$ LANGUAGE plpgsql;

            CREATE OR REPLACE FUNCTION prevent_promotion_redemption_mutation() RETURNS trigger AS $$
            BEGIN
                IF TG_OP = 'UPDATE' AND OLD.released_at IS NULL AND NEW.released_at IS NOT NULL
                    AND (to_jsonb(NEW) - 'released_at') = (to_jsonb(OLD) - 'released_at') THEN
                    RETURN NEW;
                END IF;
                IF TG_OP = 'UPDATE' AND current_setting('pos.order_purge', true) = 'on'
                    AND NEW.order_id IS NULL
                    AND (to_jsonb(NEW) - 'order_id') = (to_jsonb(OLD) - 'order_id') THEN
                    RETURN NEW;
                END IF;
                IF TG_OP = 'UPDATE' AND follows_customer_merge(to_jsonb(OLD), to_jsonb(NEW)) THEN
                    RETURN NEW;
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
            CREATE OR REPLACE FUNCTION prevent_sales_mutation() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
            END;
            $$ LANGUAGE plpgsql;

            CREATE OR REPLACE FUNCTION prevent_payments_mutation() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
            END;
            $$ LANGUAGE plpgsql;

            CREATE OR REPLACE FUNCTION prevent_store_credit_mutation() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
            END;
            $$ LANGUAGE plpgsql;

            CREATE OR REPLACE FUNCTION prevent_loyalty_mutation() RETURNS trigger AS $$
            BEGIN
                IF TG_OP = 'UPDATE' AND current_setting('pos.order_purge', true) = 'on'
                    AND (to_jsonb(NEW) ->> 'order_id') IS NULL
                    AND (to_jsonb(NEW) - 'order_id') = (to_jsonb(OLD) - 'order_id') THEN
                    RETURN NEW;
                END IF;
                RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
            END;
            $$ LANGUAGE plpgsql;

            CREATE OR REPLACE FUNCTION prevent_promotion_redemption_mutation() RETURNS trigger AS $$
            BEGIN
                IF TG_OP = 'UPDATE' AND OLD.released_at IS NULL AND NEW.released_at IS NOT NULL
                    AND (to_jsonb(NEW) - 'released_at') = (to_jsonb(OLD) - 'released_at') THEN
                    RETURN NEW;
                END IF;
                IF TG_OP = 'UPDATE' AND current_setting('pos.order_purge', true) = 'on'
                    AND NEW.order_id IS NULL
                    AND (to_jsonb(NEW) - 'order_id') = (to_jsonb(OLD) - 'order_id') THEN
                    RETURN NEW;
                END IF;
                RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
            END;
            $$ LANGUAGE plpgsql;

            DROP FUNCTION IF EXISTS follows_customer_merge(jsonb, jsonb);
        SQL);
    }
};
