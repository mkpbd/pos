<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * SC10: a selling price per pack (carton) on pack barcodes. Null = the units are sold at the
 * unit price. The price must come to a whole 2-decimal price per unit (570.00 / 24 = 23.75).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('product_barcodes', function (Blueprint $table) {
            $table->decimal('price', 18, 2)->nullable()->after('pack_name');
        });
    }

    public function down(): void
    {
        Schema::table('product_barcodes', function (Blueprint $table) {
            $table->dropColumn('price');
        });
    }
};
