<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * OPS1: what a backup run did with the uploaded files (photos, fonts, chat pictures). Runs made
 * before this have no value: only the database was copied then.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('system_backups', function (Blueprint $table) {
            // skipped | succeeded | failed
            $table->string('files_status', 20)->nullable();
            // The whole copy after the run, not only what was new.
            $table->unsignedBigInteger('files_count')->nullable();
            $table->unsignedBigInteger('files_bytes')->nullable();
            $table->text('files_error')->nullable();
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement("ALTER TABLE system_backups ADD CONSTRAINT system_backups_files_check CHECK (files_status IS NULL OR files_status IN ('skipped', 'succeeded', 'failed'))");
        }
    }

    public function down(): void
    {
        Schema::table('system_backups', function (Blueprint $table) {
            $table->dropColumn(['files_status', 'files_count', 'files_bytes', 'files_error']);
        });
    }
};
