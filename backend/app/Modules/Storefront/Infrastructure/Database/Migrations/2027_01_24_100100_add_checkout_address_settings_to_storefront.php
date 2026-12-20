<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * TH1: the address fields of the storefront checkout — the division (`required`, `optional`
 * (default: the shopper may pick one to shorten the district list, the server takes it from
 * the district otherwise) or `hidden`), the postcode (`optional` (default) or `hidden`) and the
 * area (`list` (default): the district's upazilas and thanas to choose from, with "other" to
 * type one; `text`: typed only). Additive only.
 *
 * Manual SQL (PostgreSQL):
 *   ALTER TABLE storefront_settings ADD COLUMN checkout_division varchar(8) NOT NULL DEFAULT 'optional',
 *     ADD COLUMN checkout_postcode varchar(8) NOT NULL DEFAULT 'optional',
 *     ADD COLUMN checkout_area varchar(4) NOT NULL DEFAULT 'list';
 *   ALTER TABLE storefront_settings ADD CONSTRAINT storefront_settings_checkout_address_check
 *     CHECK (checkout_division IN ('required', 'optional', 'hidden') AND checkout_postcode IN ('optional', 'hidden') AND checkout_area IN ('list', 'text'));
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('storefront_settings', function (Blueprint $table) {
            $table->string('checkout_division', 8)->default('optional');
            $table->string('checkout_postcode', 8)->default('optional');
            $table->string('checkout_area', 4)->default('list');
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement("ALTER TABLE storefront_settings ADD CONSTRAINT storefront_settings_checkout_address_check CHECK (checkout_division IN ('required', 'optional', 'hidden') AND checkout_postcode IN ('optional', 'hidden') AND checkout_area IN ('list', 'text'))");
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE storefront_settings DROP CONSTRAINT IF EXISTS storefront_settings_checkout_address_check');
        }
        Schema::table('storefront_settings', function (Blueprint $table) {
            $table->dropColumn(['checkout_division', 'checkout_postcode', 'checkout_area']);
        });
    }
};
