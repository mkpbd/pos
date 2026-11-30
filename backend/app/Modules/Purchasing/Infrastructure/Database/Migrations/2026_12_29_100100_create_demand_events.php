<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * SC8 §1: demand events — festival / season dates the owner enters (Ramadan, Eid, Pohela
 * Boishakh, Winter …) that lift (or lower) the reorder forecast on the days they cover, for all
 * categories (`category_ids` NULL) or the listed ones (and their subcategories). New table.
 *
 * Manual SQL (PostgreSQL):
 *   CREATE TABLE demand_events (
 *     id uuid PRIMARY KEY,
 *     organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
 *     name varchar(100) NOT NULL,
 *     starts_on date NOT NULL,
 *     ends_on date NOT NULL,
 *     uplift_percent numeric(6, 2) NOT NULL,
 *     category_ids jsonb NULL,
 *     notes varchar(500) NULL,
 *     created_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *     updated_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *     created_at timestamptz NULL,
 *     updated_at timestamptz NULL,
 *     CONSTRAINT demand_events_dates_check CHECK (ends_on >= starts_on),
 *     CONSTRAINT demand_events_uplift_check CHECK (uplift_percent BETWEEN -90 AND 500)
 *   );
 *   CREATE INDEX demand_events_organization_id_ends_on_index ON demand_events (organization_id, ends_on);
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('demand_events', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->string('name', 100);
            $table->date('starts_on');
            $table->date('ends_on');
            $table->decimal('uplift_percent', 6, 2);
            // NULL = every category; else category ids (subcategories included).
            $table->jsonb('category_ids')->nullable();
            $table->string('notes', 500)->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->index(['organization_id', 'ends_on']);
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::unprepared(<<<'SQL'
                ALTER TABLE demand_events
                    ADD CONSTRAINT demand_events_dates_check CHECK (ends_on >= starts_on),
                    ADD CONSTRAINT demand_events_uplift_check CHECK (uplift_percent BETWEEN -90 AND 500);
            SQL);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('demand_events');
    }
};
