<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * WH1: outbound webhooks — the addresses a shop sends its events to, and every delivery.
 *
 *   CREATE TABLE webhook_endpoints (
 *     id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations,
 *     url varchar(2048) NOT NULL, description varchar(200) NULL,
 *     events jsonb NOT NULL CHECK (jsonb_typeof(events) = 'array'),
 *     secret text NOT NULL,                       -- encrypted by the application
 *     is_active boolean NOT NULL DEFAULT true,
 *     created_by uuid NULL REFERENCES users ON DELETE SET NULL, updated_by uuid NULL …,
 *     created_at timestamptz, updated_at timestamptz);
 *   CREATE TABLE webhook_deliveries (
 *     id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations,
 *     webhook_endpoint_id uuid NOT NULL REFERENCES webhook_endpoints ON DELETE CASCADE,
 *     event varchar(40) NOT NULL, event_id uuid NOT NULL, payload json NOT NULL,
 *     status varchar(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed')),
 *     attempts smallint NOT NULL DEFAULT 0, response_status smallint NULL, response_body text NULL,
 *     error varchar(40) NULL, duration_ms integer NULL, next_attempt_at timestamptz NULL,
 *     delivered_at timestamptz NULL, created_at timestamptz, updated_at timestamptz);
 *   CREATE INDEX webhook_deliveries_endpoint_idx ON webhook_deliveries (webhook_endpoint_id, created_at);
 *   CREATE INDEX webhook_deliveries_created_idx ON webhook_deliveries (created_at);
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('webhook_endpoints', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->string('url', 2048);
            $table->string('description', 200)->nullable();
            $table->jsonb('events');
            $table->text('secret');
            $table->boolean('is_active')->default(true);
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();
            $table->index(['organization_id', 'is_active']);
        });
        DB::statement("ALTER TABLE webhook_endpoints ADD CONSTRAINT webhook_endpoints_events_array CHECK (jsonb_typeof(events) = 'array')");

        Schema::create('webhook_deliveries', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('webhook_endpoint_id')->constrained()->cascadeOnDelete();
            $table->string('event', 40);
            $table->uuid('event_id');
            // json, not jsonb: the envelope keeps its key order as sent and signed.
            $table->json('payload');
            $table->string('status', 10)->default('pending');
            $table->smallInteger('attempts')->default(0);
            $table->smallInteger('response_status')->nullable();
            $table->text('response_body')->nullable();
            $table->string('error', 40)->nullable();
            $table->integer('duration_ms')->nullable();
            $table->timestampTz('next_attempt_at')->nullable();
            $table->timestampTz('delivered_at')->nullable();
            $table->timestampsTz();
            $table->index(['webhook_endpoint_id', 'created_at'], 'webhook_deliveries_endpoint_idx');
            $table->index('created_at', 'webhook_deliveries_created_idx');
        });
        DB::statement("ALTER TABLE webhook_deliveries ADD CONSTRAINT webhook_deliveries_status_check CHECK (status IN ('pending', 'succeeded', 'failed'))");
    }

    public function down(): void
    {
        Schema::dropIfExists('webhook_deliveries');
        Schema::dropIfExists('webhook_endpoints');
    }
};
