<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * SC7 §1: shelf / bin locations per store and each variant's home locations (one primary, any
 * number of overflow) per store. No quantity per bin: stock stays per store. Stocktakes gain the
 * scope `location` (scope_ids = location ids). Additive.
 *
 * Manual SQL (PostgreSQL), after 2026_12_25_100100 (write-off approval):
 *   CREATE TABLE storage_locations (
 *     id uuid PRIMARY KEY,
 *     organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
 *     store_id uuid NOT NULL REFERENCES stores (id) ON DELETE RESTRICT,
 *     code varchar(30) NOT NULL,
 *     name varchar(100) NULL,
 *     zone varchar(30) NULL,
 *     sort_order integer NOT NULL DEFAULT 0,
 *     is_active boolean NOT NULL DEFAULT true,
 *     created_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *     updated_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *     created_at timestamptz NULL, updated_at timestamptz NULL,
 *     CONSTRAINT storage_locations_id_store_unique UNIQUE (id, store_id)
 *   );
 *   CREATE UNIQUE INDEX storage_locations_store_code_unique ON storage_locations (store_id, lower(code));
 *   CREATE INDEX storage_locations_store_order_index ON storage_locations (organization_id, store_id, sort_order);
 *   CREATE TABLE variant_locations (
 *     id uuid PRIMARY KEY,
 *     organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
 *     store_id uuid NOT NULL REFERENCES stores (id) ON DELETE RESTRICT,
 *     variant_id uuid NOT NULL REFERENCES product_variants (id) ON DELETE CASCADE,
 *     location_id uuid NOT NULL,
 *     is_primary boolean NOT NULL DEFAULT false,
 *     sort integer NOT NULL DEFAULT 0,
 *     created_at timestamptz NULL, updated_at timestamptz NULL,
 *     CONSTRAINT variant_locations_store_variant_location_unique UNIQUE (store_id, variant_id, location_id),
 *     CONSTRAINT variant_locations_location_store_foreign FOREIGN KEY (location_id, store_id)
 *       REFERENCES storage_locations (id, store_id) ON DELETE RESTRICT
 *   );
 *   CREATE UNIQUE INDEX variant_locations_one_primary ON variant_locations (store_id, variant_id) WHERE is_primary;
 *   CREATE INDEX variant_locations_location_id_index ON variant_locations (location_id);
 *   CREATE INDEX variant_locations_organization_id_variant_id_index ON variant_locations (organization_id, variant_id);
 *   ALTER TABLE stocktakes DROP CONSTRAINT stocktakes_scope_check, ADD CONSTRAINT stocktakes_scope_check
 *     CHECK (scope IN ('all', 'categories', 'products', 'location'));
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('storage_locations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('store_id')->constrained()->restrictOnDelete();
            $table->string('code', 30);
            $table->string('name', 100)->nullable();
            $table->string('zone', 30)->nullable();
            // Walking order through the store: pick and put-away lists follow it.
            $table->integer('sort_order')->default(0);
            $table->boolean('is_active')->default(true);
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            // Target of variant_locations' (location_id, store_id) foreign key.
            $table->unique(['id', 'store_id'], 'storage_locations_id_store_unique');
            $table->index(['organization_id', 'store_id', 'sort_order'], 'storage_locations_store_order_index');
        });
        DB::statement('CREATE UNIQUE INDEX storage_locations_store_code_unique ON storage_locations (store_id, lower(code))');

        Schema::create('variant_locations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('store_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('variant_id')->constrained('product_variants')->cascadeOnDelete();
            $table->uuid('location_id');
            $table->boolean('is_primary')->default(false);
            $table->integer('sort')->default(0);
            $table->timestampsTz();

            $table->unique(['store_id', 'variant_id', 'location_id'], 'variant_locations_store_variant_location_unique');
            // The location must belong to the same store.
            $table->foreign(['location_id', 'store_id'], 'variant_locations_location_store_foreign')
                ->references(['id', 'store_id'])->on('storage_locations')->restrictOnDelete();
            $table->index('location_id');
            $table->index(['organization_id', 'variant_id']);
        });
        DB::statement('CREATE UNIQUE INDEX variant_locations_one_primary ON variant_locations (store_id, variant_id) WHERE is_primary');

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE stocktakes DROP CONSTRAINT IF EXISTS stocktakes_scope_check');
            DB::statement("ALTER TABLE stocktakes ADD CONSTRAINT stocktakes_scope_check CHECK (scope IN ('all', 'categories', 'products', 'location'))");
        }
    }

    public function down(): void
    {
        // Refuses (CHECK violation) while location stocktakes exist.
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE stocktakes DROP CONSTRAINT IF EXISTS stocktakes_scope_check');
            DB::statement("ALTER TABLE stocktakes ADD CONSTRAINT stocktakes_scope_check CHECK (scope IN ('all', 'categories', 'products'))");
        }
        Schema::dropIfExists('variant_locations');
        Schema::dropIfExists('storage_locations');
    }
};
