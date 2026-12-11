<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * RP (CP1/CP2): a content page written as HTML code (wider sanitizer, storefront.custom_html)
     * and the page's own CSS (storefront.custom_css), scoped to the page body in the store.
     * Additive: existing pages stay in the visual editor without CSS.
     */
    public function up(): void
    {
        Schema::table('cms_pages', function (Blueprint $table) {
            $table->boolean('html_mode')->default(false);
            $table->text('custom_css')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('cms_pages', function (Blueprint $table) {
            $table->dropColumn(['html_mode', 'custom_css']);
        });
    }
};
