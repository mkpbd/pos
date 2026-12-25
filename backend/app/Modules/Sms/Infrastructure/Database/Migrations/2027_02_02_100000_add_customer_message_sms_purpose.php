<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * CU1: messages staff send to selected customers from the customer list are text messages of
 * their own purpose (`customer_message`, related to the customer). The list keeps every purpose
 * added since (layaway_due by LAY1, order_ready by BD3).
 *
 * Manual SQL (PostgreSQL):
 *   ALTER TABLE sms_messages DROP CONSTRAINT IF EXISTS sms_messages_purpose_check;
 *   ALTER TABLE sms_messages ADD CONSTRAINT sms_messages_purpose_check CHECK (purpose IN (…, 'customer_message'));
 */
return new class extends Migration
{
    private const BEFORE = "'otp', 'order_placed', 'order_confirmed', 'order_shipped', 'order_delivered', 'order_cancelled', 'test', 'sale_receipt', 'due_reminder', 'cart_reminder', 'batch_recall', 'birthday_points', 'layaway_due', 'order_ready'";

    public function up(): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            return;
        }

        DB::unprepared('ALTER TABLE sms_messages DROP CONSTRAINT IF EXISTS sms_messages_purpose_check;'
            .' ALTER TABLE sms_messages ADD CONSTRAINT sms_messages_purpose_check CHECK (purpose IN ('.self::BEFORE.", 'customer_message'));");
    }

    /** Refused while customer messages exist (the constraint would not hold); delete or keep them first. */
    public function down(): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            return;
        }

        DB::unprepared('ALTER TABLE sms_messages DROP CONSTRAINT IF EXISTS sms_messages_purpose_check;'
            .' ALTER TABLE sms_messages ADD CONSTRAINT sms_messages_purpose_check CHECK (purpose IN ('.self::BEFORE.'));');
    }
};
