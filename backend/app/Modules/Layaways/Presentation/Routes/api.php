<?php

use App\Modules\Layaways\Presentation\Http\Controllers\LayawayController;
use Illuminate\Support\Facades\Route;

Route::prefix('layaways')->middleware(['auth:sanctum', 'tenant'])->group(function () {
    // Reads: pos.sell or sales.view (checked in the controller).
    Route::get('settings', [LayawayController::class, 'settings']);
    Route::put('settings', [LayawayController::class, 'updateSettings'])->middleware('can:organization.update');
    Route::get('/', [LayawayController::class, 'index']);
    Route::get('{layaway}', [LayawayController::class, 'show'])->whereUuid('layaway');
    Route::post('/', [LayawayController::class, 'store'])->middleware(['can:pos.sell', 'idempotent']);
    Route::post('{layaway}/deposits', [LayawayController::class, 'deposit'])->whereUuid('layaway')->middleware(['can:pos.sell', 'idempotent'])->name('layaways.deposits');
    Route::post('{layaway}/complete', [LayawayController::class, 'complete'])->whereUuid('layaway')->middleware(['can:pos.sell', 'idempotent'])->name('layaways.complete');
    Route::post('{layaway}/cancel', [LayawayController::class, 'cancel'])->whereUuid('layaway')->middleware(['can:sales.cancel', 'idempotent'])->name('layaways.cancel');
});
