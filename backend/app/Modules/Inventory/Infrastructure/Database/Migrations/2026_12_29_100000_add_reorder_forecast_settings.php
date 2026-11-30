<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * SC8 §1: the reorder forecast settings. `forecast_method` = `recent` (the SC1 moving average)
 * or `seasonal` (last year's same window × trend, blended with recent sales; the default);
 * `trend_min` / `trend_max` clamp the year-on-year trend. Additive; existing rows get defaults.
 *
 * Manual SQL (PostgreSQL), after 2026_12_25_100100 (write-off approval):
 *   ALTER TABLE replenishment_settings
 *     ADD COLUMN forecast_method varchar(20) NOT NULL DEFAULT 'seasonal',
 *     ADD COLUMN trend_min numeric(4, 2) NOT NULL DEFAULT 0.50,
 *     ADD COLUMN trend_max numeric(4, 2) NOT NULL DEFAULT 2.00;
 *   ALTER TABLE replenishment_settings
 *     ADD CONSTRAINT replenishment_settings_forecast_method_check CHECK (forecast_method IN ('recent', 'seasonal')),
 *     ADD CONSTRAINT replenishment_settings_trend_check CHECK (trend_min BETWEEN 0.10 AND 1.00 AND trend_max BETWEEN 1.00 AND 10.00);
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('replenishment_settings', function (Blueprint $table) {
            $table->string('forecast_method', 20)->default('seasonal');
            $table->decimal('trend_min', 4, 2)->default('0.50');
            $table->decimal('trend_max', 4, 2)->default('2.00');
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::unprepared(<<<'SQL'
                ALTER TABLE replenishment_settings
                    ADD CONSTRAINT replenishment_settings_forecast_method_check CHECK (forecast_method IN ('recent', 'seasonal')),
                    ADD CONSTRAINT replenishment_settings_trend_check CHECK (trend_min BETWEEN 0.10 AND 1.00 AND trend_max BETWEEN 1.00 AND 10.00);
            SQL);
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::unprepared(<<<'SQL'
                ALTER TABLE replenishment_settings
                    DROP CONSTRAINT IF EXISTS replenishment_settings_forecast_method_check,
                    DROP CONSTRAINT IF EXISTS replenishment_settings_trend_check;
            SQL);
        }
        Schema::table('replenishment_settings', function (Blueprint $table) {
            $table->dropColumn(['forecast_method', 'trend_min', 'trend_max']);
        });
    }
};
