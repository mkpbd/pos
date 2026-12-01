<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * BN1: a staff user's language for the admin (and the server's validation messages).
 * A NOT NULL column with a constant default is a catalog-only change in PostgreSQL 11+ (no rewrite).
 *
 * Manual SQL (PostgreSQL):
 *   ALTER TABLE users ADD COLUMN locale varchar(5) NOT NULL DEFAULT 'en';
 *   ALTER TABLE users ADD CONSTRAINT users_locale_check CHECK (locale IN ('en', 'bn'));
 * Rollback:
 *   ALTER TABLE users DROP CONSTRAINT IF EXISTS users_locale_check;
 *   ALTER TABLE users DROP COLUMN locale;
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('locale', 5)->default('en');
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement("ALTER TABLE users ADD CONSTRAINT users_locale_check CHECK (locale IN ('en', 'bn'))");
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_locale_check');
        }

        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('locale');
        });
    }
};
