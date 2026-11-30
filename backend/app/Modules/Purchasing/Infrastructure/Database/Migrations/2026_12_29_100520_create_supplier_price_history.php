<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * SC8 §3: supplier price history — one point per supplier, variant and source. `unit_cost` is
 * the net price per stock unit after the line discount and before the bill discount (free
 * units not spread in): the supplier's price for the product, comparable with quotes and the
 * catalog; bonus units and bill discounts are terms of one deal, not the product's price.
 * Sources: posted goods receipts (accepted lines, quantity-weighted per variant; dated by the
 * supplier invoice date), supplier quotes (per quote line; dated by the day the quote was
 * received, organization-local) and catalog cost changes (dated by the change day).
 * A receipt or a quote has at most one point per variant (partial unique index), so the
 * backfill below is idempotent (ON CONFLICT DO NOTHING). Additive.
 *
 * Manual SQL (PostgreSQL):
 *   CREATE TABLE supplier_price_history (
 *     id uuid PRIMARY KEY,
 *     organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
 *     supplier_id uuid NOT NULL REFERENCES suppliers (id) ON DELETE RESTRICT,
 *     variant_id uuid NOT NULL REFERENCES product_variants (id) ON DELETE RESTRICT,
 *     unit_cost numeric(18,4) NOT NULL,
 *     source_type varchar(20) NOT NULL,
 *     source_id uuid NOT NULL,
 *     recorded_on date NOT NULL,
 *     created_at timestamptz NULL,
 *     CONSTRAINT supplier_price_history_unit_cost_check CHECK (unit_cost >= 0),
 *     CONSTRAINT supplier_price_history_source_type_check CHECK (source_type IN ('goods_receipt', 'supplier_quote', 'catalog'))
 *   );
 *   CREATE INDEX supplier_price_history_supplier_id_variant_id_recorded_on_index ON supplier_price_history (supplier_id, variant_id, recorded_on);
 *   CREATE INDEX supplier_price_history_organization_id_variant_id_recorded_on_index ON supplier_price_history (organization_id, variant_id, recorded_on);
 *   CREATE UNIQUE INDEX supplier_price_history_source_unique ON supplier_price_history (source_type, source_id, variant_id)
 *     WHERE source_type IN ('goods_receipt', 'supplier_quote');
 *   -- then the two backfill INSERTs in up().
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('supplier_price_history', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('supplier_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('variant_id')->constrained('product_variants')->restrictOnDelete();
            $table->decimal('unit_cost', 18, 4);
            $table->string('source_type', 20);
            // goods_receipts.id, supplier_quotes.id or supplier_products.id (by source_type).
            $table->uuid('source_id');
            $table->date('recorded_on');
            $table->timestampTz('created_at')->nullable();

            $table->index(['supplier_id', 'variant_id', 'recorded_on']);
            // The price history read is by variant (all suppliers).
            $table->index(['organization_id', 'variant_id', 'recorded_on']);
        });

        if (DB::getDriverName() !== 'pgsql') {
            return;
        }
        DB::unprepared(<<<'SQL'
            ALTER TABLE supplier_price_history ADD CONSTRAINT supplier_price_history_unit_cost_check CHECK (unit_cost >= 0);
            ALTER TABLE supplier_price_history ADD CONSTRAINT supplier_price_history_source_type_check
                CHECK (source_type IN ('goods_receipt', 'supplier_quote', 'catalog'));
            CREATE UNIQUE INDEX supplier_price_history_source_unique ON supplier_price_history (source_type, source_id, variant_id)
                WHERE source_type IN ('goods_receipt', 'supplier_quote');
        SQL);

        self::backfill((string) config('app.timezone'));
    }

    /**
     * Points from posted receipts and received quotes (safe to run again).
     */
    public static function backfill(string $defaultTimezone): void
    {
        DB::statement(<<<'SQL'
            INSERT INTO supplier_price_history (id, organization_id, supplier_id, variant_id, unit_cost, source_type, source_id, recorded_on, created_at)
            SELECT gen_random_uuid(), r.organization_id, r.supplier_id, l.variant_id,
                   ROUND(SUM(l.unit_cost * (100 - l.discount_percent) / 100 * l.accepted_quantity) / SUM(l.accepted_quantity), 4),
                   'goods_receipt', r.id, r.invoice_date, now()
            FROM goods_receipts r
            JOIN goods_receipt_lines l ON l.goods_receipt_id = r.id
            WHERE r.status = 'posted' AND l.accepted_quantity > 0 AND l.unit_cost * (100 - l.discount_percent) > 0
            GROUP BY r.organization_id, r.supplier_id, l.variant_id, r.id, r.invoice_date
            ON CONFLICT (source_type, source_id, variant_id) WHERE source_type IN ('goods_receipt', 'supplier_quote') DO NOTHING
        SQL);

        DB::statement(<<<'SQL'
            INSERT INTO supplier_price_history (id, organization_id, supplier_id, variant_id, unit_cost, source_type, source_id, recorded_on, created_at)
            SELECT gen_random_uuid(), q.organization_id, rs.supplier_id, rl.variant_id, ql.unit_price, 'supplier_quote', q.id,
                   (q.received_at AT TIME ZONE COALESCE(NULLIF(o.timezone, ''), ?))::date, now()
            FROM supplier_quotes q
            JOIN supplier_quote_lines ql ON ql.supplier_quote_id = q.id
            JOIN rfq_suppliers rs ON rs.id = q.rfq_supplier_id
            JOIN rfq_lines rl ON rl.id = ql.rfq_line_id
            JOIN organizations o ON o.id = q.organization_id
            WHERE q.status = 'received'
            ON CONFLICT (source_type, source_id, variant_id) WHERE source_type IN ('goods_receipt', 'supplier_quote') DO NOTHING
        SQL, [$defaultTimezone]);
    }

    public function down(): void
    {
        Schema::dropIfExists('supplier_price_history');
    }
};
