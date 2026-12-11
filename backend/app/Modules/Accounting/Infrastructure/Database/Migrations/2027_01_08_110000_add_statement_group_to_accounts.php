<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * ACC3b: the financial-statement head of an account (StatementGroup). Nullable — null means
 * the default for its type and system key, so existing accounts need no backfill. Additive
 * only: a nullable column without a default does not rewrite the table.
 */
return new class extends Migration
{
    private const GROUPS = [
        'current_assets', 'non_current_assets', 'current_liabilities', 'non_current_liabilities', 'equity',
        'revenue', 'other_income', 'operating_expenses', 'cost_of_sales', 'other_expenses',
    ];

    public function up(): void
    {
        Schema::table('accounts', fn (Blueprint $table) => $table->string('statement_group', 40)->nullable());
        $list = implode(', ', array_map(fn (string $g) => "'{$g}'", self::GROUPS));
        DB::statement("ALTER TABLE accounts ADD CONSTRAINT accounts_statement_group_check CHECK (statement_group IS NULL OR statement_group IN ({$list}))");
    }

    public function down(): void
    {
        DB::statement('ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_statement_group_check');
        Schema::table('accounts', fn (Blueprint $table) => $table->dropColumn('statement_group'));
    }
};
