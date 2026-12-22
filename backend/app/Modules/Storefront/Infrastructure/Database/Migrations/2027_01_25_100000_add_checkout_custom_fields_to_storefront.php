<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * CF1: the store's own checkout fields — a list of
 * `{key, label, label_bn, type, required, options}` (CheckoutCustomFields) the shopper fills in
 * at checkout. Null = none. Additive only; existing rows keep a checkout without extra fields.
 *
 * Manual SQL (PostgreSQL):
 *   ALTER TABLE storefront_settings ADD COLUMN checkout_custom_fields jsonb NULL;
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('storefront_settings', function (Blueprint $table) {
            $table->jsonb('checkout_custom_fields')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('storefront_settings', function (Blueprint $table) {
            $table->dropColumn('checkout_custom_fields');
        });
    }
};
