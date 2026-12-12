<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * BD3 click & collect. Additive only.
 *
 * - `orders.fulfilment`: `delivery` (default; every earlier order) or `pickup` (collected at a
 *   pickup point — no address, no delivery fee, no courier).
 * - `orders.pickup_point_id` (RESTRICT) / `pickup_point_name`: the pickup point a pickup order
 *   is collected from and its name as it was at placement.
 * - `orders.ready_at`: when a pickup order was marked ready for pickup (its `shipped` step).
 * - `sms_messages.purpose`: the `order_ready` text message.
 *
 * Manual SQL (PostgreSQL):
 *   ALTER TABLE orders ADD COLUMN fulfilment varchar(10) NOT NULL DEFAULT 'delivery',
 *     ADD COLUMN pickup_point_id uuid NULL REFERENCES pickup_points ON DELETE RESTRICT,
 *     ADD COLUMN pickup_point_name varchar(60) NULL, ADD COLUMN ready_at timestamptz NULL,
 *     ADD CONSTRAINT orders_fulfilment_check CHECK (fulfilment IN ('delivery', 'pickup')),
 *     ADD CONSTRAINT orders_pickup_point_check CHECK ((fulfilment = 'pickup') = (pickup_point_id IS NOT NULL));
 *   ALTER TABLE sms_messages DROP CONSTRAINT IF EXISTS sms_messages_purpose_check; (re-created with 'order_ready')
 */
return new class extends Migration
{
    private const PURPOSES = "'otp', 'order_placed', 'order_confirmed', 'order_shipped', 'order_delivered', 'order_cancelled', 'test', 'sale_receipt', 'due_reminder', 'cart_reminder', 'batch_recall', 'birthday_points', 'layaway_due'";

    public function up(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            $table->string('fulfilment', 10)->default('delivery');
            $table->foreignUuid('pickup_point_id')->nullable()->constrained('pickup_points')->restrictOnDelete();
            $table->string('pickup_point_name', 60)->nullable();
            $table->timestampTz('ready_at')->nullable();
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement("ALTER TABLE orders ADD CONSTRAINT orders_fulfilment_check CHECK (fulfilment IN ('delivery', 'pickup'))");
            DB::statement("ALTER TABLE orders ADD CONSTRAINT orders_pickup_point_check CHECK ((fulfilment = 'pickup') = (pickup_point_id IS NOT NULL))");
            DB::statement('ALTER TABLE sms_messages DROP CONSTRAINT IF EXISTS sms_messages_purpose_check');
            DB::statement('ALTER TABLE sms_messages ADD CONSTRAINT sms_messages_purpose_check CHECK (purpose IN ('.self::PURPOSES.", 'order_ready'))");
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE sms_messages DROP CONSTRAINT IF EXISTS sms_messages_purpose_check');
            DB::statement('ALTER TABLE sms_messages ADD CONSTRAINT sms_messages_purpose_check CHECK (purpose IN ('.self::PURPOSES.')) NOT VALID');
            DB::statement('ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_pickup_point_check');
            DB::statement('ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_fulfilment_check');
        }
        Schema::table('orders', function (Blueprint $table) {
            $table->dropConstrainedForeignId('pickup_point_id');
            $table->dropColumn(['fulfilment', 'pickup_point_name', 'ready_at']);
        });
    }
};
