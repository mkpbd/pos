<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * SC8 §4: ordering in cartons. Purchase order and goods receipt lines remember the pack
 * (product_barcodes row with units > 1) the line was entered in: the number of packs, a
 * snapshot of the units per pack and the pack's name, and the price per pack when it was
 * given. `quantity` and `unit_cost` stay in stock units (quantity = pack_quantity ×
 * units_per_pack). Additive only: existing lines stay in pieces (all null).
 *
 * The pack barcode may later be deleted (product edits replace barcodes): the reference is
 * then cleared and the snapshot columns keep the document readable.
 *
 * Manual SQL (PostgreSQL), for each of purchase_order_lines and goods_receipt_lines:
 *   ALTER TABLE <table>
 *     ADD COLUMN pack_barcode_id uuid NULL REFERENCES product_barcodes (id) ON DELETE SET NULL,
 *     ADD COLUMN pack_quantity numeric(18,3) NULL,
 *     ADD COLUMN units_per_pack numeric(18,3) NULL,
 *     ADD COLUMN pack_name varchar(40) NULL,
 *     ADD COLUMN pack_unit_cost numeric(18,4) NULL,
 *     ADD CONSTRAINT <table>_pack_check CHECK ((units_per_pack IS NULL AND pack_quantity IS NULL AND pack_unit_cost IS NULL)
 *       OR (units_per_pack > 1 AND pack_quantity > 0 AND (pack_unit_cost IS NULL OR pack_unit_cost >= 0)));
 *   CREATE INDEX <table>_pack_barcode_id_index ON <table> (pack_barcode_id) WHERE pack_barcode_id IS NOT NULL;
 */
return new class extends Migration
{
    private const TABLES = ['purchase_order_lines', 'goods_receipt_lines'];

    public function up(): void
    {
        foreach (self::TABLES as $name) {
            Schema::table($name, function (Blueprint $table) {
                $table->foreignUuid('pack_barcode_id')->nullable()->constrained('product_barcodes')->nullOnDelete();
                $table->decimal('pack_quantity', 18, 3)->nullable();
                $table->decimal('units_per_pack', 18, 3)->nullable();
                $table->string('pack_name', 40)->nullable();
                $table->decimal('pack_unit_cost', 18, 4)->nullable();
            });
            DB::statement("ALTER TABLE {$name} ADD CONSTRAINT {$name}_pack_check CHECK ("
                .'(units_per_pack IS NULL AND pack_quantity IS NULL AND pack_unit_cost IS NULL)'
                .' OR (units_per_pack > 1 AND pack_quantity > 0 AND (pack_unit_cost IS NULL OR pack_unit_cost >= 0)))');
            DB::statement("CREATE INDEX {$name}_pack_barcode_id_index ON {$name} (pack_barcode_id) WHERE pack_barcode_id IS NOT NULL");
        }
    }

    public function down(): void
    {
        foreach (self::TABLES as $name) {
            DB::statement("DROP INDEX IF EXISTS {$name}_pack_barcode_id_index");
            DB::statement("ALTER TABLE {$name} DROP CONSTRAINT IF EXISTS {$name}_pack_check");
            Schema::table($name, function (Blueprint $table) {
                $table->dropConstrainedForeignId('pack_barcode_id');
                $table->dropColumn(['pack_quantity', 'units_per_pack', 'pack_name', 'pack_unit_cost']);
            });
        }
    }
};
