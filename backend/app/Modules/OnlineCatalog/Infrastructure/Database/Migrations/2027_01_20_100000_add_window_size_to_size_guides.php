<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * SG2: how big a size guide opens on the product page. NULL = as the theme says
 * (`layout.size_guide_width`), so existing guides keep their look.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('size_guides', function (Blueprint $table) {
            $table->string('window_size', 10)->nullable();
        });
        DB::statement("ALTER TABLE size_guides ADD CONSTRAINT size_guides_window_size_check CHECK (window_size IN ('small', 'medium', 'large', 'full'))");
    }

    public function down(): void
    {
        Schema::table('size_guides', function (Blueprint $table) {
            $table->dropColumn('window_size');
        });
    }
};
