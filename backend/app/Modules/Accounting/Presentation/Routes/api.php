<?php

use App\Modules\Accounting\Presentation\Http\Controllers\AccountingController;
use App\Modules\Accounting\Presentation\Http\Controllers\AccountingExportController;
use App\Modules\Accounting\Presentation\Http\Controllers\AccountMappingController;
use App\Modules\Accounting\Presentation\Http\Controllers\BankingController;
use App\Modules\Accounting\Presentation\Http\Controllers\StatementController;
use Illuminate\Support\Facades\Route;

// ACC1: the books.
Route::middleware(['auth:sanctum', 'tenant'])->prefix('accounting')->group(function () {
    Route::get('accounts', [AccountingController::class, 'accounts'])->middleware('can:accounting.view');
    Route::post('accounts', [AccountingController::class, 'storeAccount'])->middleware('can:accounting.manage');
    Route::patch('accounts/{account}', [AccountingController::class, 'updateAccount'])->whereUuid('account')->middleware('can:accounting.manage');
    Route::delete('accounts/{account}', [AccountingController::class, 'destroyAccount'])->whereUuid('account')->middleware('can:accounting.manage');

    Route::get('journals', [AccountingController::class, 'journals'])->middleware('can:accounting.view');
    Route::post('journals', [AccountingController::class, 'storeJournal'])->middleware(['can:accounting.manage', 'idempotent']);
    Route::get('journals/{journal}', [AccountingController::class, 'journal'])->whereUuid('journal')->middleware('can:accounting.view');
    Route::post('journals/{journal}/reverse', [AccountingController::class, 'reverseJournal'])->whereUuid('journal')->middleware(['can:accounting.manage', 'idempotent']);

    Route::get('opening-balances', [AccountingController::class, 'openingBalances'])->middleware('can:accounting.view');
    Route::post('opening-balances', [AccountingController::class, 'setOpeningBalances'])->middleware(['can:accounting.manage', 'idempotent']);

    Route::get('ledger/{account}', [AccountingController::class, 'ledger'])->whereUuid('account')->middleware('can:accounting.view');

    Route::get('settings', [AccountingController::class, 'settings'])->middleware('can:accounting.view');
    Route::patch('settings', [AccountingController::class, 'updateSettings'])->middleware('can:accounting.manage');
    Route::get('posting-status', [AccountingController::class, 'postingStatus'])->middleware('can:accounting.view');
    Route::post('repost', [AccountingController::class, 'repost'])->middleware('can:accounting.manage');

    // ACC2 §1: money transfers and bank reconciliation.
    Route::post('transfers', [BankingController::class, 'transfer'])->middleware(['can:accounting.manage', 'idempotent']);
    Route::get('reconciliations', [BankingController::class, 'index'])->middleware('can:accounting.view');
    Route::post('reconciliations', [BankingController::class, 'store'])->middleware('can:accounting.manage');
    Route::get('reconciliations/{reconciliation}', [BankingController::class, 'show'])->whereUuid('reconciliation')->middleware('can:accounting.view');
    Route::patch('reconciliations/{reconciliation}', [BankingController::class, 'update'])->whereUuid('reconciliation')->middleware('can:accounting.manage');
    Route::put('reconciliations/{reconciliation}/lines', [BankingController::class, 'lines'])->whereUuid('reconciliation')->middleware('can:accounting.manage');
    Route::post('reconciliations/{reconciliation}/finish', [BankingController::class, 'finish'])->whereUuid('reconciliation')->middleware('can:accounting.manage');
    Route::post('reconciliations/{reconciliation}/undo', [BankingController::class, 'undo'])->whereUuid('reconciliation')->middleware('can:accounting.manage');
    Route::delete('reconciliations/{reconciliation}', [BankingController::class, 'destroy'])->whereUuid('reconciliation')->middleware('can:accounting.manage');

    // ACC2 §3: Tally / QuickBooks / CSV export of the journals.
    Route::get('export', AccountingExportController::class)->middleware('can:accounting.view');
    // ACC3a: account mapping.
    Route::get('mappings', [AccountMappingController::class, 'index'])->middleware('can:accounting.view');
    Route::put('mappings', [AccountMappingController::class, 'update'])->middleware('can:accounting.manage');
    // ACC3b: financial statements.
    Route::get('statements/{statement}', [StatementController::class, 'show'])->whereIn('statement', ['financial_position', 'profit_and_loss', 'cash_flow', 'trial_balance', 'general_ledger', 'day_book'])->middleware('can:accounting.view');
});
