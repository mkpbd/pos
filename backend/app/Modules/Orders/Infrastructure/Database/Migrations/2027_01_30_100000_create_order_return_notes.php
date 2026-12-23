<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * WR1: staff notes on a web return ("customer will drop it at the shop", "box was open"),
 * with who wrote them and when. Never shown to the shopper. Append-only, like the order's
 * staff notes (WO3).
 *
 * Manual SQL (PostgreSQL), same as up():
 *   CREATE TABLE order_return_notes (
 *       id uuid PRIMARY KEY,
 *       organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
 *       order_return_id uuid NOT NULL REFERENCES order_returns (id) ON DELETE RESTRICT,
 *       body varchar(1000) NOT NULL,
 *       actor_user_id uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *       created_at timestamptz NOT NULL
 *   );
 *   CREATE INDEX order_return_notes_order_return_id_created_at_index ON order_return_notes (order_return_id, created_at);
 *   ALTER TABLE order_return_notes ADD CONSTRAINT order_return_notes_body_check CHECK (length(btrim(body)) > 0);
 *   CREATE TRIGGER order_return_notes_append_only BEFORE UPDATE OR DELETE ON order_return_notes
 *       FOR EACH ROW EXECUTE FUNCTION prevent_order_detail_mutation();
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('order_return_notes', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('order_return_id')->constrained()->restrictOnDelete();
            $table->string('body', 1000);
            $table->foreignUuid('actor_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('created_at');

            $table->index(['order_return_id', 'created_at']);
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE order_return_notes ADD CONSTRAINT order_return_notes_body_check CHECK (length(btrim(body)) > 0)');
            DB::statement('CREATE TRIGGER order_return_notes_append_only BEFORE UPDATE OR DELETE ON order_return_notes FOR EACH ROW EXECUTE FUNCTION prevent_order_detail_mutation()');
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('order_return_notes');
    }
};
