<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * SHIP2: Pathao as a second courier API. `api_options` holds the provider's non-secret
 * settings (Pathao: `{store_id, sandbox}`); the client id and secret use the SHIP1
 * `api_key` / `secret_key` columns. The provider CHECK now allows `pathao`.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('couriers', function (Blueprint $table) {
            $table->jsonb('api_options')->nullable()->after('webhook_token');
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE couriers DROP CONSTRAINT IF EXISTS couriers_provider_check');
            DB::statement("ALTER TABLE couriers ADD CONSTRAINT couriers_provider_check CHECK (provider IS NULL OR provider IN ('steadfast', 'pathao'))");
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            // Pathao couriers go back to being shipped by hand before the narrower CHECK returns.
            DB::statement("UPDATE couriers SET provider = NULL, api_key = NULL, secret_key = NULL, webhook_token = NULL WHERE provider = 'pathao'");
            DB::statement('ALTER TABLE couriers DROP CONSTRAINT IF EXISTS couriers_provider_check');
            DB::statement("ALTER TABLE couriers ADD CONSTRAINT couriers_provider_check CHECK (provider IS NULL OR provider IN ('steadfast'))");
        }

        Schema::table('couriers', function (Blueprint $table) {
            $table->dropColumn('api_options');
        });
    }
};
