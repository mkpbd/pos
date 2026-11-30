<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * SC6: batch recall notices to customers are text messages of their own purpose
 * (`batch_recall`, related to the batch).
 */
return new class extends Migration
{
    public function up(): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            return;
        }

        DB::unprepared(<<<'SQL'
            ALTER TABLE sms_messages DROP CONSTRAINT IF EXISTS sms_messages_purpose_check;
            ALTER TABLE sms_messages ADD CONSTRAINT sms_messages_purpose_check
                CHECK (purpose IN ('otp', 'order_placed', 'order_confirmed', 'order_shipped', 'order_delivered', 'order_cancelled', 'test', 'sale_receipt', 'due_reminder', 'cart_reminder', 'batch_recall'));
        SQL);
    }

    public function down(): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            return;
        }

        DB::unprepared(<<<'SQL'
            ALTER TABLE sms_messages DROP CONSTRAINT IF EXISTS sms_messages_purpose_check;
            ALTER TABLE sms_messages ADD CONSTRAINT sms_messages_purpose_check
                CHECK (purpose IN ('otp', 'order_placed', 'order_confirmed', 'order_shipped', 'order_delivered', 'order_cancelled', 'test', 'sale_receipt', 'due_reminder', 'cart_reminder'));
        SQL);
    }
};
