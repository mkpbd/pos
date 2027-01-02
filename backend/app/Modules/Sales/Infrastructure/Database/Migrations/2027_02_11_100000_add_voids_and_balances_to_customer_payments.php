<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * CT2: collecting dues at the till.
 *
 * - `customer_payments.balance_before` and `sales.balance_before`: what the customer owed just
 *   before the document, so a reprinted receipt shows the same figures (null = made before CT2,
 *   or a walk-in sale).
 * - A payment recorded by mistake can be voided: the row stays, marked void with who and why.
 *   The table stays append-only; its trigger lets two changes through: the void (once, no other
 *   column changed) and CU1c's customer merge.
 *
 * Manual SQL (PostgreSQL), in one transaction:
 *   ALTER TABLE sales ADD COLUMN balance_before numeric(18,2) NULL;
 *   ALTER TABLE customer_payments
 *     ADD COLUMN balance_before numeric(18,2) NULL,
 *     ADD COLUMN voided_at timestamptz(0) NULL,
 *     ADD COLUMN voided_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *     ADD COLUMN void_reason varchar(255) NULL;
 *   ALTER TABLE customer_payments ADD CONSTRAINT customer_payments_void_check
 *     CHECK ((voided_at IS NULL) = (void_reason IS NULL));
 *   (then the CREATE FUNCTION and trigger statements of up())
 * Rollback: down(). It refuses while voided payments exist: without the columns they would count
 * as paid again.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sales', function (Blueprint $table) {
            $table->decimal('balance_before', 18, 2)->nullable();
        });
        Schema::table('customer_payments', function (Blueprint $table) {
            $table->decimal('balance_before', 18, 2)->nullable();
            $table->timestampTz('voided_at')->nullable();
            $table->foreignUuid('voided_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('void_reason', 255)->nullable();
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::unprepared(<<<'SQL'
                ALTER TABLE customer_payments ADD CONSTRAINT customer_payments_void_check
                    CHECK ((voided_at IS NULL) = (void_reason IS NULL));

                CREATE OR REPLACE FUNCTION prevent_customer_payment_mutation() RETURNS trigger AS $$
                BEGIN
                    IF TG_OP = 'UPDATE' AND OLD.voided_at IS NULL AND NEW.voided_at IS NOT NULL
                        AND (to_jsonb(NEW) - ARRAY['voided_at', 'voided_by', 'void_reason'])
                            = (to_jsonb(OLD) - ARRAY['voided_at', 'voided_by', 'void_reason']) THEN
                        RETURN NEW;
                    END IF;
                    IF TG_OP = 'UPDATE' AND follows_customer_merge(to_jsonb(OLD), to_jsonb(NEW)) THEN
                        RETURN NEW;
                    END IF;
                    RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
                END;
                $$ LANGUAGE plpgsql;

                DROP TRIGGER IF EXISTS customer_payments_append_only ON customer_payments;
                CREATE TRIGGER customer_payments_append_only BEFORE UPDATE OR DELETE ON customer_payments
                    FOR EACH ROW EXECUTE FUNCTION prevent_customer_payment_mutation();
            SQL);
        }
    }

    public function down(): void
    {
        if (DB::table('customer_payments')->whereNotNull('voided_at')->exists()) {
            throw new RuntimeException('Voided customer payments exist; removing the void columns would count them as paid again.');
        }

        if (DB::getDriverName() === 'pgsql') {
            DB::unprepared(<<<'SQL'
                DROP TRIGGER IF EXISTS customer_payments_append_only ON customer_payments;
                CREATE TRIGGER customer_payments_append_only BEFORE UPDATE OR DELETE ON customer_payments
                    FOR EACH ROW EXECUTE FUNCTION prevent_sales_mutation();
                DROP FUNCTION IF EXISTS prevent_customer_payment_mutation();
                ALTER TABLE customer_payments DROP CONSTRAINT IF EXISTS customer_payments_void_check;
            SQL);
        }
        Schema::table('customer_payments', function (Blueprint $table) {
            $table->dropConstrainedForeignId('voided_by');
            $table->dropColumn(['balance_before', 'voided_at', 'void_reason']);
        });
        Schema::table('sales', function (Blueprint $table) {
            $table->dropColumn('balance_before');
        });
    }
};
