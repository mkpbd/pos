<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * SHIP1: a shipment booked through a courier's API keeps the courier's consignment id
 * (set once, at booking), the courier's own last status (`courier_status`, raw) and when it
 * was last read (`courier_synced_at`). A consignment belongs to one shipment per courier;
 * the partial index serves the status sync, which only reads open booked parcels.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('shipments', function (Blueprint $table) {
            $table->string('consignment_id', 40)->nullable()->after('tracking_number');
            $table->string('courier_status', 40)->nullable()->after('consignment_id');
            $table->timestampTz('courier_synced_at')->nullable()->after('courier_status');
        });

        DB::statement('CREATE UNIQUE INDEX shipments_courier_consignment_unique ON shipments (courier_id, consignment_id) WHERE consignment_id IS NOT NULL');
        DB::statement("CREATE INDEX shipments_courier_sync_index ON shipments (courier_synced_at) WHERE consignment_id IS NOT NULL AND status IN ('handed_over', 'in_transit')");
    }

    public function down(): void
    {
        DB::statement('DROP INDEX IF EXISTS shipments_courier_sync_index');
        DB::statement('DROP INDEX IF EXISTS shipments_courier_consignment_unique');

        Schema::table('shipments', function (Blueprint $table) {
            $table->dropColumn(['consignment_id', 'courier_status', 'courier_synced_at']);
        });
    }
};
