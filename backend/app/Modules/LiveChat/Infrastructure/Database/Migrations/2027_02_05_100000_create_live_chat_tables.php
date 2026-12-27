<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * LC1a: live chat between shoppers of the online store and the shop's staff.
 *
 * `live_chat_settings`: one row per organization once saved (off without a row).
 * `live_chats`: one conversation. The browser holds a random token (only its sha256 is stored);
 * `customer_id` is the signed-in shopper's customer (`signed_in`), or the customer found by the
 * phone number a guest typed (not proven, for staff only).
 * `live_chat_messages`: numbered 1, 2, 3, … in each chat; `client_id` makes a repeated send harmless.
 *
 * Manual SQL (PostgreSQL), same as up():
 *   CREATE TABLE live_chat_settings (
 *       id uuid PRIMARY KEY,
 *       organization_id uuid NOT NULL UNIQUE REFERENCES organizations (id) ON DELETE RESTRICT,
 *       enabled boolean NOT NULL DEFAULT false,
 *       greeting varchar(200) NULL,
 *       greeting_bn varchar(200) NULL,
 *       updated_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *       created_at timestamptz NULL,
 *       updated_at timestamptz NULL
 *   );
 *   CREATE TABLE live_chats (
 *       id uuid PRIMARY KEY,
 *       organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
 *       token_hash char(64) NOT NULL UNIQUE,
 *       customer_id uuid NULL REFERENCES customers (id) ON DELETE SET NULL,
 *       signed_in boolean NOT NULL DEFAULT false,
 *       name varchar(120) NOT NULL,
 *       phone varchar(11) NULL,
 *       language varchar(2) NOT NULL DEFAULT 'en',
 *       status varchar(10) NOT NULL DEFAULT 'open',
 *       assigned_to uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *       last_position integer NOT NULL DEFAULT 0,
 *       shopper_position integer NOT NULL DEFAULT 0,
 *       staff_read_position integer NOT NULL DEFAULT 0,
 *       started_at timestamptz NOT NULL,
 *       last_message_at timestamptz NOT NULL,
 *       closed_at timestamptz NULL,
 *       closed_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *       CONSTRAINT live_chats_check CHECK (language IN ('en', 'bn') AND status IN ('open', 'closed'))
 *   );
 *   CREATE INDEX live_chats_inbox_index ON live_chats (organization_id, status, last_message_at);
 *   CREATE INDEX live_chats_customer_id_index ON live_chats (customer_id);
 *   CREATE TABLE live_chat_messages (
 *       id uuid PRIMARY KEY,
 *       chat_id uuid NOT NULL REFERENCES live_chats (id) ON DELETE CASCADE,
 *       organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
 *       position integer NOT NULL,
 *       role varchar(10) NOT NULL,
 *       user_id uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *       client_id uuid NOT NULL,
 *       body text NOT NULL,
 *       created_at timestamptz NOT NULL,
 *       CONSTRAINT live_chat_messages_chat_id_position_unique UNIQUE (chat_id, position),
 *       CONSTRAINT live_chat_messages_chat_id_client_id_unique UNIQUE (chat_id, client_id),
 *       CONSTRAINT live_chat_messages_check CHECK (role IN ('shopper', 'staff') AND position > 0 AND length(btrim(body)) > 0)
 *   );
 * Undo: DROP TABLE live_chat_messages; DROP TABLE live_chats; DROP TABLE live_chat_settings;
 * (this removes every chat: take a copy first).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('live_chat_settings', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->unique()->constrained()->restrictOnDelete();
            $table->boolean('enabled')->default(false);
            $table->string('greeting', 200)->nullable();
            $table->string('greeting_bn', 200)->nullable();
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();
        });

        Schema::create('live_chats', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            // sha256 (hex) of the random token the browser holds.
            $table->char('token_hash', 64)->unique();
            $table->foreignUuid('customer_id')->nullable()->index()->constrained()->nullOnDelete();
            $table->boolean('signed_in')->default(false);
            $table->string('name', 120);
            $table->string('phone', 11)->nullable();
            $table->string('language', 2)->default('en');
            // open | closed
            $table->string('status', 10)->default('open');
            $table->foreignUuid('assigned_to')->nullable()->constrained('users')->nullOnDelete();
            // The newest message, the newest one of the shopper, and how far staff have read.
            $table->integer('last_position')->default(0);
            $table->integer('shopper_position')->default(0);
            $table->integer('staff_read_position')->default(0);
            $table->timestampTz('started_at');
            $table->timestampTz('last_message_at');
            $table->timestampTz('closed_at')->nullable();
            $table->foreignUuid('closed_by')->nullable()->constrained('users')->nullOnDelete();

            $table->index(['organization_id', 'status', 'last_message_at'], 'live_chats_inbox_index');
        });

        Schema::create('live_chat_messages', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('chat_id')->constrained('live_chats')->cascadeOnDelete();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->integer('position');
            // shopper | staff
            $table->string('role', 10);
            $table->foreignUuid('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->uuid('client_id');
            $table->text('body');
            $table->timestampTz('created_at');

            $table->unique(['chat_id', 'position']);
            $table->unique(['chat_id', 'client_id']);
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement("ALTER TABLE live_chats ADD CONSTRAINT live_chats_check CHECK (language IN ('en', 'bn') AND status IN ('open', 'closed'))");
            DB::statement("ALTER TABLE live_chat_messages ADD CONSTRAINT live_chat_messages_check CHECK (role IN ('shopper', 'staff') AND position > 0 AND length(btrim(body)) > 0)");
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('live_chat_messages');
        Schema::dropIfExists('live_chats');
        Schema::dropIfExists('live_chat_settings');
    }
};
