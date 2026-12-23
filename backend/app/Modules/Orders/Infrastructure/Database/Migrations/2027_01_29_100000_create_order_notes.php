<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * WO3: staff notes on a web order — internal remarks ("called, no answer", "wants it after
 * 5pm"), with who wrote them and when. Never shown to the shopper. Append-only: a note is not
 * edited or removed; only a permanent delete of a clean cancelled order (WO1,
 * `pos.order_purge = 'on'`) takes them with it.
 *
 * Manual SQL (PostgreSQL), same as up():
 *   CREATE TABLE order_notes (
 *       id uuid PRIMARY KEY,
 *       organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
 *       order_id uuid NOT NULL REFERENCES orders (id) ON DELETE RESTRICT,
 *       body varchar(1000) NOT NULL,
 *       actor_user_id uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *       created_at timestamptz NOT NULL
 *   );
 *   CREATE INDEX order_notes_order_id_created_at_index ON order_notes (order_id, created_at);
 *   ALTER TABLE order_notes ADD CONSTRAINT order_notes_body_check CHECK (length(btrim(body)) > 0);
 *   CREATE TRIGGER order_notes_append_only BEFORE UPDATE OR DELETE ON order_notes
 *       FOR EACH ROW EXECUTE FUNCTION prevent_order_detail_mutation();
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('order_notes', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('order_id')->constrained()->restrictOnDelete();
            $table->string('body', 1000);
            $table->foreignUuid('actor_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('created_at');

            $table->index(['order_id', 'created_at']);
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE order_notes ADD CONSTRAINT order_notes_body_check CHECK (length(btrim(body)) > 0)');
            DB::statement('CREATE TRIGGER order_notes_append_only BEFORE UPDATE OR DELETE ON order_notes FOR EACH ROW EXECUTE FUNCTION prevent_order_detail_mutation()');
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('order_notes');
    }
};
