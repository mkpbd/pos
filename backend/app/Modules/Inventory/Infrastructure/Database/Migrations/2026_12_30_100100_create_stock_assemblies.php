<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * SC9: kit assemblies — posted on create (no drafts, no edits, no deletes; the opposite kind
 * undoes one). `assemble` turns component stock into kit stock, `disassemble` the reverse. The
 * lines snapshot the bill of materials used (quantity = BOM quantity × kit quantity) with the
 * cost and the batches each component left from (or came back to).
 *
 * Manual SQL (PostgreSQL):
 *   CREATE TABLE stock_assemblies (
 *     id uuid PRIMARY KEY,
 *     organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
 *     branch_id uuid NOT NULL REFERENCES branches (id) ON DELETE RESTRICT,
 *     store_id uuid NOT NULL REFERENCES stores (id) ON DELETE RESTRICT,
 *     number varchar(30) NOT NULL,
 *     kind varchar(20) NOT NULL CHECK (kind IN ('assemble', 'disassemble')),
 *     kit_variant_id uuid NOT NULL REFERENCES product_variants (id) ON DELETE RESTRICT,
 *     quantity numeric(18, 3) NOT NULL CHECK (quantity > 0),
 *     kit_batch_id uuid NULL REFERENCES batches (id) ON DELETE RESTRICT,
 *     kit_unit_cost numeric(18, 4) NOT NULL DEFAULT 0,
 *     total_cost numeric(18, 2) NOT NULL DEFAULT 0,
 *     notes text NULL,
 *     created_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *     posted_at timestamptz NOT NULL,
 *     created_at timestamptz NULL, updated_at timestamptz NULL,
 *     UNIQUE (organization_id, number)
 *   );
 *   CREATE INDEX ON stock_assemblies (organization_id, branch_id, created_at);
 *   CREATE INDEX ON stock_assemblies (organization_id, kit_variant_id);
 *   CREATE TABLE stock_assembly_lines (
 *     id uuid PRIMARY KEY,
 *     organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
 *     stock_assembly_id uuid NOT NULL REFERENCES stock_assemblies (id) ON DELETE CASCADE,
 *     component_variant_id uuid NOT NULL REFERENCES product_variants (id) ON DELETE RESTRICT,
 *     quantity numeric(18, 3) NOT NULL CHECK (quantity > 0),
 *     unit_cost numeric(18, 4) NOT NULL DEFAULT 0,
 *     total_cost numeric(18, 2) NOT NULL DEFAULT 0,
 *     allocations jsonb NOT NULL DEFAULT '[]',
 *     sort integer NOT NULL DEFAULT 0
 *   );
 *   CREATE INDEX ON stock_assembly_lines (stock_assembly_id);
 *   CREATE INDEX ON stock_assembly_lines (organization_id, component_variant_id);
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('stock_assemblies', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('branch_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('store_id')->constrained()->restrictOnDelete();
            $table->string('number', 30);
            $table->string('kind', 20);
            $table->foreignUuid('kit_variant_id')->constrained('product_variants')->restrictOnDelete();
            $table->decimal('quantity', 18, 3);
            $table->foreignUuid('kit_batch_id')->nullable()->constrained('batches')->restrictOnDelete();
            $table->decimal('kit_unit_cost', 18, 4)->default(0);
            $table->decimal('total_cost', 18, 2)->default(0);
            $table->text('notes')->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('posted_at');
            $table->timestampsTz();

            $table->unique(['organization_id', 'number']);
            $table->index(['organization_id', 'branch_id', 'created_at']);
            $table->index(['organization_id', 'kit_variant_id']);
        });

        Schema::create('stock_assembly_lines', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('stock_assembly_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('component_variant_id')->constrained('product_variants')->restrictOnDelete();
            $table->decimal('quantity', 18, 3);
            $table->decimal('unit_cost', 18, 4)->default(0);
            $table->decimal('total_cost', 18, 2)->default(0);
            $table->jsonb('allocations')->default('[]');
            $table->integer('sort')->default(0);

            $table->index('stock_assembly_id');
            $table->index(['organization_id', 'component_variant_id']);
        });

        DB::statement("ALTER TABLE stock_assemblies ADD CONSTRAINT stock_assemblies_kind_check CHECK (kind IN ('assemble', 'disassemble'))");
        DB::statement('ALTER TABLE stock_assemblies ADD CONSTRAINT stock_assemblies_quantity_check CHECK (quantity > 0)');
        DB::statement('ALTER TABLE stock_assembly_lines ADD CONSTRAINT stock_assembly_lines_quantity_check CHECK (quantity > 0)');
    }

    public function down(): void
    {
        Schema::dropIfExists('stock_assembly_lines');
        Schema::dropIfExists('stock_assemblies');
    }
};
