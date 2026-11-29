<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * ACC2 §1: money accounts (accounts that hold money and can be reconciled, with optional bank
 * details) and bank reconciliations — a statement date and balance per account, the journal
 * lines ticked against it (a line is reconciled once, ever) and at most one draft per account.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('accounts', function (Blueprint $table) {
            $table->boolean('is_money')->default(false);
            $table->string('bank_name', 120)->nullable();
            $table->string('account_number', 40)->nullable();
            $table->string('bank_branch', 120)->nullable();
        });

        // The default chart's money accounts.
        DB::table('accounts')->whereIn('system_key', ['cash', 'card', 'mobile', 'bank', 'cash_transfers'])->update(['is_money' => true]);

        Schema::create('bank_reconciliations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('account_id')->constrained()->restrictOnDelete();
            $table->date('statement_date');
            $table->decimal('statement_balance', 18, 2);
            $table->string('status', 10)->default('draft');
            $table->foreignUuid('finished_by')->nullable()->constrained('users')->nullOnDelete();
            // Microseconds: the latest finished reconciliation of an account is the one with the greatest finished_at.
            $table->timestampTz('finished_at', 6)->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->index(['organization_id', 'account_id', 'status']);
        });

        Schema::create('bank_reconciliation_lines', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('bank_reconciliation_id')->constrained()->cascadeOnDelete();
            // A journal line is reconciled once, ever.
            $table->foreignUuid('journal_line_id')->unique()->constrained()->restrictOnDelete();

            $table->index('bank_reconciliation_id');
        });

        // One draft per account.
        DB::statement("CREATE UNIQUE INDEX bank_reconciliations_one_draft ON bank_reconciliations (account_id) WHERE status = 'draft'");

        if (DB::getDriverName() === 'pgsql') {
            DB::statement("ALTER TABLE bank_reconciliations ADD CONSTRAINT bank_reconciliations_status_check CHECK (status IN ('draft', 'finished'))");
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('bank_reconciliation_lines');
        Schema::dropIfExists('bank_reconciliations');
        Schema::table('accounts', fn (Blueprint $table) => $table->dropColumn(['is_money', 'bank_name', 'account_number', 'bank_branch']));
    }
};
