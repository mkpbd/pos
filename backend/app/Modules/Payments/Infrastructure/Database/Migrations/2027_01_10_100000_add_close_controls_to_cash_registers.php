<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * REG1: register close controls — a register may hide the expected cash until the drawer is
 * counted (blind close) and require a manager's approval when the variance passes a limit; a
 * session keeps the note / coin count it was closed with and who approved its variance.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('cash_registers', function (Blueprint $table) {
            $table->boolean('blind_close')->default(false)->after('is_active');
            $table->decimal('variance_limit', 18, 2)->nullable()->after('blind_close');
        });
        Schema::table('cash_register_sessions', function (Blueprint $table) {
            $table->jsonb('counted_denominations')->nullable()->after('counted_cash');
            $table->foreignUuid('variance_approved_by')->nullable()->after('variance')->constrained('users')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('cash_register_sessions', function (Blueprint $table) {
            $table->dropConstrainedForeignId('variance_approved_by');
            $table->dropColumn('counted_denominations');
        });
        Schema::table('cash_registers', function (Blueprint $table) {
            $table->dropColumn(['blind_close', 'variance_limit']);
        });
    }
};
