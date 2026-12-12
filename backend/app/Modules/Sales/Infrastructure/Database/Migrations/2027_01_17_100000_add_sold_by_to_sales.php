<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * HR3c: the salesperson of a till sale, when it was not the cashier who rang it up (sales
 * commission). Null = the cashier (`created_by`) sold it.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sales', function (Blueprint $table) {
            $table->foreignUuid('sold_by_user_id')->nullable()->after('customer_id')->constrained('users')->nullOnDelete();
            $table->index(['organization_id', 'sold_by_user_id', 'sold_at'], 'sales_sold_by_idx');
        });
    }

    public function down(): void
    {
        Schema::table('sales', function (Blueprint $table) {
            $table->dropIndex('sales_sold_by_idx');
            $table->dropConstrainedForeignId('sold_by_user_id');
        });
    }
};
