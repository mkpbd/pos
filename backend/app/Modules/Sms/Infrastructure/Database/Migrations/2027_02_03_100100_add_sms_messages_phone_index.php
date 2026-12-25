<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * CU1b: the messages sent to one phone, newest first (a customer's timeline). Additive.
 *
 * Manual SQL (PostgreSQL), same as up(); on a busy production table it can be built without
 * blocking writes, outside a transaction, with CREATE INDEX CONCURRENTLY:
 *   CREATE INDEX sms_messages_org_phone_created_index ON sms_messages (organization_id, to_phone, created_at DESC);
 */
return new class extends Migration
{
    public function up(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('CREATE INDEX IF NOT EXISTS sms_messages_org_phone_created_index ON sms_messages (organization_id, to_phone, created_at DESC)');
        } else {
            Schema::table('sms_messages', fn ($table) => $table->index(['organization_id', 'to_phone', 'created_at'], 'sms_messages_org_phone_created_index'));
        }
    }

    public function down(): void
    {
        DB::statement('DROP INDEX IF EXISTS sms_messages_org_phone_created_index');
    }
};
