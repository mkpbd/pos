<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * MC1: the categories a product is shown in besides its main one (`products.category_id`).
 * New table; nothing existing changes. Deleting a category still in use is refused, as for the
 * main category.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('product_extra_categories', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('product_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('category_id')->constrained()->restrictOnDelete();

            $table->unique(['product_id', 'category_id']);
            $table->index('category_id');
            $table->index('organization_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('product_extra_categories');
    }
};
