<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * SHIP1: a courier can be linked to the courier company's merchant API (`provider`,
 * only `steadfast` today; null = a courier staff hand parcels to by hand). The API key,
 * the secret key and the token the courier's status webhook must send are encrypted at
 * rest by the model (`encrypted` cast), so they are `text`.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('couriers', function (Blueprint $table) {
            $table->string('provider', 20)->nullable()->after('tracking_url_template');
            $table->text('api_key')->nullable()->after('provider');
            $table->text('secret_key')->nullable()->after('api_key');
            $table->text('webhook_token')->nullable()->after('secret_key');
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement("ALTER TABLE couriers ADD CONSTRAINT couriers_provider_check CHECK (provider IS NULL OR provider IN ('steadfast'))");
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE couriers DROP CONSTRAINT IF EXISTS couriers_provider_check');
        }

        Schema::table('couriers', function (Blueprint $table) {
            $table->dropColumn(['provider', 'api_key', 'secret_key', 'webhook_token']);
        });
    }
};
