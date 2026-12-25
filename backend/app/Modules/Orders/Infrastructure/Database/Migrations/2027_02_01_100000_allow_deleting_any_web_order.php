<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * WD1: any web order may be deleted for good (DeleteOrderPermanently), not only a clean cancelled
 * one. The order's own rows go (lines, address, history, parcel, returns…); records that belong to
 * the books stay and only lose their link to it: COD remittance lines (they keep the order number,
 * new column `order_number`), loyalty points, coupon uses and reviews. Payments, stock movements,
 * journals and expenses never pointed at the order by key and are not touched.
 *
 * While the delete has set `pos.order_purge = 'on'` (SET LOCAL, inside its transaction):
 * - prevent_order_detail_mutation lets an UPDATE through as well as a DELETE (the remittance line
 *   losing its order);
 * - guard_order_return_line lets a DELETE through;
 * - prevent_loyalty_mutation and prevent_promotion_redemption_mutation let exactly one change
 *   through: `order_id` set to NULL, every other column unchanged.
 * Nothing else sets the flag.
 *
 * Manual SQL (PostgreSQL), in one transaction:
 *   (the four CREATE OR REPLACE FUNCTION statements below, then)
 *   ALTER TABLE cod_remittance_lines ADD COLUMN order_number varchar(40);
 *   SET LOCAL pos.order_purge = 'on';
 *   UPDATE cod_remittance_lines l SET order_number = o.number FROM orders o WHERE o.id = l.order_id;
 *   ALTER TABLE cod_remittance_lines ALTER COLUMN order_number SET NOT NULL;
 *   ALTER TABLE cod_remittance_lines ALTER COLUMN order_id DROP NOT NULL;
 *   ALTER TABLE reviews ALTER COLUMN order_line_id DROP NOT NULL;
 * Rollback: the previous four functions (as in 2027_01_27_100000, 2026_11_01_130100 and the
 * loyalty / promotions migrations). The columns are left as they are: rows may already have lost
 * their order, and setting NOT NULL back would fail or need them deleted.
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
                IF TG_OP IN ('DELETE', 'UPDATE') AND current_setting('pos.order_purge', true) = 'on' THEN
                    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
                    RETURN NEW;
                END IF;
                RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
            END;
            $$ LANGUAGE plpgsql;

            CREATE OR REPLACE FUNCTION guard_order_return_line() RETURNS trigger AS $$
            BEGIN
                IF TG_OP = 'DELETE' THEN
                    IF current_setting('pos.order_purge', true) = 'on' THEN RETURN OLD; END IF;
                    RAISE EXCEPTION 'order_return_lines rows cannot be deleted';
                END IF;
                IF NEW.return_id <> OLD.return_id OR NEW.order_line_id <> OLD.order_line_id
                    OR NEW.organization_id <> OLD.organization_id OR NEW.requested_quantity <> OLD.requested_quantity THEN
                    RAISE EXCEPTION 'order_return_lines identity columns cannot change';
                END IF;
                RETURN NEW;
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

            ALTER TABLE cod_remittance_lines ADD COLUMN order_number varchar(40);
            SET LOCAL pos.order_purge = 'on';
            UPDATE cod_remittance_lines l SET order_number = o.number FROM orders o WHERE o.id = l.order_id;
            SET LOCAL pos.order_purge = 'off';
            ALTER TABLE cod_remittance_lines ALTER COLUMN order_number SET NOT NULL;
            ALTER TABLE cod_remittance_lines ALTER COLUMN order_id DROP NOT NULL;
            ALTER TABLE reviews ALTER COLUMN order_line_id DROP NOT NULL;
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
                IF TG_OP = 'DELETE' AND current_setting('pos.order_purge', true) = 'on' THEN
                    RETURN OLD;
                END IF;
                RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
            END;
            $$ LANGUAGE plpgsql;

            CREATE OR REPLACE FUNCTION guard_order_return_line() RETURNS trigger AS $$
            BEGIN
                IF TG_OP = 'DELETE' THEN
                    RAISE EXCEPTION 'order_return_lines rows cannot be deleted';
                END IF;
                IF NEW.return_id <> OLD.return_id OR NEW.order_line_id <> OLD.order_line_id
                    OR NEW.organization_id <> OLD.organization_id OR NEW.requested_quantity <> OLD.requested_quantity THEN
                    RAISE EXCEPTION 'order_return_lines identity columns cannot change';
                END IF;
                RETURN NEW;
            END;
            $$ LANGUAGE plpgsql;

            CREATE OR REPLACE FUNCTION prevent_loyalty_mutation() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
            END;
            $$ LANGUAGE plpgsql;

            CREATE OR REPLACE FUNCTION prevent_promotion_redemption_mutation() RETURNS trigger AS $$
            BEGIN
                IF TG_OP = 'UPDATE' AND OLD.released_at IS NULL AND NEW.released_at IS NOT NULL
                    AND (to_jsonb(NEW) - 'released_at') = (to_jsonb(OLD) - 'released_at') THEN
                    RETURN NEW;
                END IF;
                RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
            END;
            $$ LANGUAGE plpgsql;
        SQL);
    }
};
