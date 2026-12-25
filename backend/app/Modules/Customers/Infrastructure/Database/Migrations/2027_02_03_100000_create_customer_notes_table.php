<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * CU1b: staff notes on a customer — internal remarks ("prefers delivery after 5pm", "ask
 * before giving credit"), with who wrote them and when; a pinned note stays on top. Never
 * shown to the customer. The author or a user with customers.manage may edit or remove one;
 * the audit log keeps the text of every change.
 *
 * Manual SQL (PostgreSQL), same as up():
 *   CREATE TABLE customer_notes (
 *       id uuid PRIMARY KEY,
 *       organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
 *       customer_id uuid NOT NULL REFERENCES customers (id) ON DELETE RESTRICT,
 *       body varchar(2000) NOT NULL,
 *       is_pinned boolean NOT NULL DEFAULT false,
 *       created_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *       updated_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *       created_at timestamptz NULL,
 *       updated_at timestamptz NULL
 *   );
 *   CREATE INDEX customer_notes_customer_id_created_at_index ON customer_notes (customer_id, created_at);
 *   ALTER TABLE customer_notes ADD CONSTRAINT customer_notes_body_check CHECK (length(btrim(body)) > 0);
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('customer_notes', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('customer_id')->constrained()->restrictOnDelete();
            $table->string('body', 2000);
            $table->boolean('is_pinned')->default(false);
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->index(['customer_id', 'created_at']);
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE customer_notes ADD CONSTRAINT customer_notes_body_check CHECK (length(btrim(body)) > 0)');
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('customer_notes');
    }
};
