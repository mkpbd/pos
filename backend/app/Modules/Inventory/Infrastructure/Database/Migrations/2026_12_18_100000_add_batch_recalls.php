<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * SC6 §1: batch recalls. A recall is kept on the batch (who, when, why, whether it blocks
 * sales; lifting clears the block and keeps the rest). `recall_count` numbers the batch's
 * recalls, so customer notices are sent once per phone and recall.
 *
 * Manual SQL (PostgreSQL):
 *   ALTER TABLE batches ADD COLUMN recalled_at timestamptz NULL, ADD COLUMN recall_reason varchar(500) NULL,
 *       ADD COLUMN recall_blocks_sales boolean NOT NULL DEFAULT false,
 *       ADD COLUMN recalled_by uuid NULL REFERENCES users(id) ON DELETE SET NULL,
 *       ADD COLUMN recall_count smallint NOT NULL DEFAULT 0, ADD COLUMN recall_lifted_at timestamptz NULL,
 *       ADD COLUMN recall_lifted_by uuid NULL REFERENCES users(id) ON DELETE SET NULL, ADD COLUMN recall_lift_note varchar(500) NULL;
 *   CREATE INDEX batches_recalled_index ON batches (organization_id, recalled_at) WHERE recalled_at IS NOT NULL;
 *   CREATE INDEX stock_movements_batch_index ON stock_movements (batch_id, type) WHERE batch_id IS NOT NULL;
 *   CREATE TABLE batch_recall_notices (id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id),
 *       batch_id uuid NOT NULL REFERENCES batches(id), recall_count smallint NOT NULL,
 *       customer_id uuid NULL REFERENCES customers(id) ON DELETE SET NULL, phone_masked varchar(20) NOT NULL,
 *       phone_hash char(64) NOT NULL, sms_message_id uuid NULL, status varchar(10) NOT NULL,
 *       created_by uuid NULL REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL,
 *       UNIQUE (batch_id, recall_count, phone_hash));
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('batches', function (Blueprint $table) {
            $table->timestampTz('recalled_at')->nullable();
            $table->string('recall_reason', 500)->nullable();
            $table->boolean('recall_blocks_sales')->default(false);
            $table->foreignUuid('recalled_by')->nullable()->constrained('users')->nullOnDelete();
            $table->unsignedSmallInteger('recall_count')->default(0);
            $table->timestampTz('recall_lifted_at')->nullable();
            $table->foreignUuid('recall_lifted_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('recall_lift_note', 500)->nullable();
        });
        DB::statement('CREATE INDEX batches_recalled_index ON batches (organization_id, recalled_at) WHERE recalled_at IS NOT NULL');
        // The batch trace reads the ledger by batch.
        DB::statement('CREATE INDEX stock_movements_batch_index ON stock_movements (batch_id, type) WHERE batch_id IS NOT NULL');

        Schema::create('batch_recall_notices', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('batch_id')->constrained()->restrictOnDelete();
            $table->unsignedSmallInteger('recall_count');
            $table->foreignUuid('customer_id')->nullable()->constrained()->nullOnDelete();
            // Never the full number: `017••••678`; the keyed hash only tells phones apart.
            $table->string('phone_masked', 20);
            $table->char('phone_hash', 64);
            $table->uuid('sms_message_id')->nullable();
            $table->string('status', 10);
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('created_at');

            $table->unique(['batch_id', 'recall_count', 'phone_hash']);
            $table->index(['organization_id', 'batch_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('batch_recall_notices');
        DB::statement('DROP INDEX IF EXISTS stock_movements_batch_index');
        DB::statement('DROP INDEX IF EXISTS batches_recalled_index');
        Schema::table('batches', function (Blueprint $table) {
            $table->dropConstrainedForeignId('recalled_by');
            $table->dropConstrainedForeignId('recall_lifted_by');
            $table->dropColumn(['recalled_at', 'recall_reason', 'recall_blocks_sales', 'recall_count', 'recall_lifted_at', 'recall_lift_note']);
        });
    }
};
