<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * CF1: what the shopper answered to the store's own checkout fields, as
 * `[{key, label, type, value}]` with the labels of the time of ordering (later edits of the
 * fields do not change old orders). Null = nothing answered. Additive only.
 *
 * Manual SQL (PostgreSQL):
 *   ALTER TABLE orders ADD COLUMN custom_fields jsonb NULL;
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            $table->jsonb('custom_fields')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            $table->dropColumn('custom_fields');
        });
    }
};
