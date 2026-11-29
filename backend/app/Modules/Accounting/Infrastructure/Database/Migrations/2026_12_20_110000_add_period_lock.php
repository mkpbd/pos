<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * ACC2 §2: the period lock. accounting_settings.locked_through — no manual journal may be dated
 * on or before it; journals.document_date — an automatic journal of a document dated in the
 * locked period is dated the first open day and keeps the document's own day here.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('accounting_settings', fn (Blueprint $table) => $table->date('locked_through')->nullable());
        Schema::table('journals', fn (Blueprint $table) => $table->date('document_date')->nullable());
    }

    public function down(): void
    {
        Schema::table('journals', fn (Blueprint $table) => $table->dropColumn('document_date'));
        Schema::table('accounting_settings', fn (Blueprint $table) => $table->dropColumn('locked_through'));
    }
};
