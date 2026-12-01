<?php

use App\Modules\Shared\Infrastructure\Persistence\ConcurrentIndex;
use Illuminate\Database\Migrations\Migration;

/**
 * H2b (docs/PERFORMANCE.md): an account's balance over all its lines, index-only — the ledger's
 * opening balance (all lines − the listed range − the lines after it) and a bank
 * reconciliation's opening balance (its account's lines on finished reconciliations). Before,
 * each summed the 330 000 lines of a busy cash account through the heap (~330 ms / ~190 ms).
 * The date lives on the journal, and journal_lines is append-only, so the date is not copied to
 * the lines. Built CONCURRENTLY.
 */
return new class extends Migration
{
    public $withinTransaction = false;

    public function up(): void
    {
        ConcurrentIndex::create('journal_lines_account_balance_index', 'journal_lines (account_id, id) INCLUDE (organization_id, branch_id, debit, credit)',
            'journal_lines (account_id, id)');
    }

    public function down(): void
    {
        ConcurrentIndex::drop('journal_lines_account_balance_index');
    }
};
