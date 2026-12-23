<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // MF1: one level of folders to keep the media library in order. Filing is optional;
        // a picture with no folder is shown under "Not in a folder".
        Schema::create('media_folders', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->string('name', 60);
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();
        });
        // Names are unique per organization, ignoring case ("Eid" and "eid" are one folder).
        DB::statement('CREATE UNIQUE INDEX media_folders_organization_name_unique ON media_folders (organization_id, lower(name))');

        Schema::table('media', function (Blueprint $table) {
            // Nullable, no default: no table rewrite. Deleting a folder leaves its pictures unfiled.
            $table->foreignUuid('folder_id')->nullable()->constrained('media_folders')->nullOnDelete();
            $table->index(['organization_id', 'folder_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::table('media', function (Blueprint $table) {
            $table->dropIndex(['organization_id', 'folder_id', 'created_at']);
            $table->dropConstrainedForeignId('folder_id');
        });
        Schema::dropIfExists('media_folders');
    }
};
