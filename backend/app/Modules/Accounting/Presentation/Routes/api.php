<?php

use App\Modules\Accounting\Presentation\Http\Controllers\AccountingController;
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
});
