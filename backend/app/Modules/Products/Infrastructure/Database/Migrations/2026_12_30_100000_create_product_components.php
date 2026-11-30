<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * SC9: the bill of materials of a kit (gift pack, hamper, combo pack, break-bulk sack): which
 * component variants, and how many of each, make one kit. A kit is an ordinary stocked product;
 * Inventory's assemblies turn component stock into kit stock (and back).
 *
 * Manual SQL (PostgreSQL):
 *   CREATE TABLE product_components (
 *     id uuid PRIMARY KEY,
 *     organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
 *     kit_variant_id uuid NOT NULL REFERENCES product_variants (id) ON DELETE RESTRICT,
 *     component_variant_id uuid NOT NULL REFERENCES product_variants (id) ON DELETE RESTRICT,
 *     quantity numeric(18, 3) NOT NULL CHECK (quantity > 0),
 *     sort integer NOT NULL DEFAULT 0,
 *     created_at timestamptz NULL, updated_at timestamptz NULL,
 *     CONSTRAINT product_components_kit_component_unique UNIQUE (kit_variant_id, component_variant_id),
 *     CONSTRAINT product_components_not_self_check CHECK (kit_variant_id <> component_variant_id)
 *   );
 *   CREATE INDEX product_components_organization_id_component_variant_id_index ON product_components (organization_id, component_variant_id);
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('product_components', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('kit_variant_id')->constrained('product_variants')->restrictOnDelete();
            $table->foreignUuid('component_variant_id')->constrained('product_variants')->restrictOnDelete();
            $table->decimal('quantity', 18, 3);
            $table->integer('sort')->default(0);
            $table->timestampsTz();

            $table->unique(['kit_variant_id', 'component_variant_id'], 'product_components_kit_component_unique');
            $table->index(['organization_id', 'component_variant_id']);
        });

        DB::statement('ALTER TABLE product_components ADD CONSTRAINT product_components_quantity_check CHECK (quantity > 0)');
        DB::statement('ALTER TABLE product_components ADD CONSTRAINT product_components_not_self_check CHECK (kit_variant_id <> component_variant_id)');
    }

    public function down(): void
    {
        Schema::dropIfExists('product_components');
    }
};
