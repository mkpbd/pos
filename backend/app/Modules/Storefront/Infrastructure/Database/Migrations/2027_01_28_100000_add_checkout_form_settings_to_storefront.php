<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * CF2: more of the checkout form set by the store (Online store → Settings → Checkout, and the
 * page builder's Checkout form): the delivery note (`optional` (default) or `hidden`) and the
 * names of the standard fields, `{<field>: {en?, bn?}}` (null = the standard names). Additive
 * only; existing stores keep the form as it was.
 *
 * Manual SQL (PostgreSQL):
 *   ALTER TABLE storefront_settings ADD COLUMN checkout_notes varchar(8) NOT NULL DEFAULT 'optional',
 *     ADD COLUMN checkout_field_labels jsonb NULL;
 *   ALTER TABLE storefront_settings ADD CONSTRAINT storefront_settings_checkout_notes_check
 *     CHECK (checkout_notes IN ('optional', 'hidden'));
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('storefront_settings', function (Blueprint $table) {
            $table->string('checkout_notes', 8)->default('optional');
            $table->jsonb('checkout_field_labels')->nullable();
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement("ALTER TABLE storefront_settings ADD CONSTRAINT storefront_settings_checkout_notes_check CHECK (checkout_notes IN ('optional', 'hidden'))");
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE storefront_settings DROP CONSTRAINT IF EXISTS storefront_settings_checkout_notes_check');
        }
        Schema::table('storefront_settings', function (Blueprint $table) {
            $table->dropColumn(['checkout_notes', 'checkout_field_labels']);
        });
    }
};
