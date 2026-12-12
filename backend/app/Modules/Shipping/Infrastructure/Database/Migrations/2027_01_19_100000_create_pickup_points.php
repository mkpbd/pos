<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * BD3 click & collect: the stores shoppers may collect an online order from. One pickup
 * point per store; the order is fulfilled from that store's stock. Orders reference pickup
 * points ON DELETE RESTRICT, so a used pickup point can only be deactivated.
 *
 * Manual SQL (PostgreSQL):
 *   CREATE TABLE pickup_points (id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations ON DELETE RESTRICT,
 *     store_id uuid NOT NULL REFERENCES stores ON DELETE RESTRICT, name varchar(60) NOT NULL, instructions varchar(300) NULL,
 *     is_active boolean NOT NULL DEFAULT true, sort_order integer NOT NULL DEFAULT 0,
 *     created_by uuid NULL REFERENCES users ON DELETE SET NULL, updated_by uuid NULL REFERENCES users ON DELETE SET NULL,
 *     created_at timestamptz NULL, updated_at timestamptz NULL, UNIQUE (organization_id, store_id));
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('pickup_points', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('store_id')->constrained('stores')->restrictOnDelete();
            $table->string('name', 60);
            $table->string('instructions', 300)->nullable();
            $table->boolean('is_active')->default(true);
            $table->integer('sort_order')->default(0);
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->unique(['organization_id', 'store_id']);
            $table->index(['organization_id', 'sort_order']);
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE pickup_points ADD CONSTRAINT pickup_points_name_check CHECK (length(trim(name)) > 0)');
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('pickup_points');
    }
};
