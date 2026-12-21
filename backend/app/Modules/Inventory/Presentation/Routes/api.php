<?php

use App\Modules\Inventory\Presentation\Http\Controllers\AdjustmentController;
use App\Modules\Inventory\Presentation\Http\Controllers\AssemblyController;
use App\Modules\Inventory\Presentation\Http\Controllers\BatchRecallController;
use App\Modules\Inventory\Presentation\Http\Controllers\LocationController;
use App\Modules\Inventory\Presentation\Http\Controllers\NearExpiryController;
use App\Modules\Inventory\Presentation\Http\Controllers\PutAwayController;
use App\Modules\Inventory\Presentation\Http\Controllers\ReorderRuleController;
use App\Modules\Inventory\Presentation\Http\Controllers\ReplenishmentSettingsController;
use App\Modules\Inventory\Presentation\Http\Controllers\SerialController;
use App\Modules\Inventory\Presentation\Http\Controllers\StockController;
use App\Modules\Inventory\Presentation\Http\Controllers\StocktakeController;
use App\Modules\Inventory\Presentation\Http\Controllers\TransferController;
use App\Modules\Inventory\Presentation\Http\Controllers\TransferPickListController;
use Illuminate\Support\Facades\Route;

// IN-01 – IN-04 (audit 4): stock-changing writes replay a retry sent with the same Idempotency-Key (key optional).
Route::prefix('inventory')->middleware(['auth:sanctum', 'tenant'])->group(function () {
    Route::get('stock', [StockController::class, 'index'])->middleware('can:inventory.view');
    Route::get('batches', [StockController::class, 'batches'])->middleware('can:inventory.view');
    // SC6: batch trace and recalls.
    Route::get('batches/{batch}/trace', [BatchRecallController::class, 'trace'])->whereUuid('batch')->middleware('can:inventory.view');
    Route::post('batches/{batch}/recall', [BatchRecallController::class, 'recall'])->whereUuid('batch')->middleware(['can:inventory.recall', 'idempotent']);
    Route::post('batches/{batch}/lift-recall', [BatchRecallController::class, 'lift'])->whereUuid('batch')->middleware(['can:inventory.recall', 'idempotent']);
    Route::get('recalls', [BatchRecallController::class, 'index'])->middleware('can:inventory.view');
    Route::get('movements', [StockController::class, 'movements'])->middleware('can:inventory.view');
    Route::get('valuation', [StockController::class, 'valuation'])->middleware(['can:inventory.view', 'can:products.view_cost']);

    // ST2d: serial-number register.
    Route::get('serials', [SerialController::class, 'index'])->middleware('can:inventory.view');
    Route::get('serials/{serial}', [SerialController::class, 'show'])->whereUuid('serial')->middleware('can:inventory.view');
    Route::get('stores/{store}/serials', [SerialController::class, 'inStock'])->whereUuid('store')->middleware('can:inventory.view');

    Route::get('adjustments', [AdjustmentController::class, 'index'])->middleware('can:inventory.view');
    Route::post('adjustments', [AdjustmentController::class, 'store'])->middleware(['can:inventory.adjust', 'idempotent:optional']);
    Route::get('adjustments/{adjustment}', [AdjustmentController::class, 'show'])->middleware('can:inventory.view');
    // SC6: write-offs above the approval limit wait for a manager; the near-expiry worklist.
    Route::post('adjustments/{adjustment}/approve', [AdjustmentController::class, 'approve'])->whereUuid('adjustment')->middleware(['can:inventory.approve_write_off', 'idempotent:optional']);
    Route::post('adjustments/{adjustment}/reject', [AdjustmentController::class, 'reject'])->whereUuid('adjustment')->middleware(['can:inventory.approve_write_off', 'idempotent:optional']);
    Route::get('near-expiry', [NearExpiryController::class, 'index'])->middleware('can:inventory.view');

    // SC9: kit assemblies and break-downs (posted on create).
    Route::get('assemblies', [AssemblyController::class, 'index'])->middleware('can:inventory.view');
    Route::get('assemblies/preview', [AssemblyController::class, 'preview'])->middleware('can:inventory.view');
    Route::post('assemblies', [AssemblyController::class, 'store'])->middleware(['can:inventory.assemble', 'idempotent:optional']);
    Route::get('assemblies/{assembly}', [AssemblyController::class, 'show'])->whereUuid('assembly')->middleware('can:inventory.view');

    Route::get('transfers', [TransferController::class, 'index'])->middleware('can:inventory.view');
    Route::post('transfers', [TransferController::class, 'store'])->middleware(['can:inventory.transfer', 'idempotent:optional']);
    Route::get('transfers/source-stores', [TransferController::class, 'sourceStores'])->middleware('can:inventory.transfer');
    Route::get('transfers/{transfer}', [TransferController::class, 'show'])->middleware('can:inventory.view');
    Route::get('transfers/{transfer}/challan.pdf', [TransferController::class, 'challan'])->middleware('can:inventory.view');
    // SC7: what to pick in the source store, in its location order.
    Route::get('transfers/{transfer}/pick-list', TransferPickListController::class)->middleware('can:inventory.view');
    Route::post('transfers/{transfer}/receive', [TransferController::class, 'receive'])->middleware(['can:inventory.transfer', 'idempotent:optional']);
    Route::post('transfers/{transfer}/cancel', [TransferController::class, 'cancel'])->middleware(['can:inventory.transfer', 'idempotent:optional']);
    // ST2b: transfer requests (the destination asks, the source dispatches or rejects).
    Route::post('transfers/requests', [TransferController::class, 'request'])->middleware(['can:inventory.transfer', 'idempotent:optional']);
    Route::post('transfers/{transfer}/dispatch', [TransferController::class, 'dispatch'])->middleware(['can:inventory.transfer', 'idempotent:optional']);
    Route::post('transfers/{transfer}/reject', [TransferController::class, 'reject'])->middleware(['can:inventory.transfer', 'idempotent:optional']);

    // SC1: per-store reorder rules and replenishment settings.
    Route::get('reorder-rules', [ReorderRuleController::class, 'index'])->middleware('can:inventory.view');
    Route::put('reorder-rules', [ReorderRuleController::class, 'upsert'])->middleware('can:inventory.manage');
    Route::delete('reorder-rules/{reorderRule}', [ReorderRuleController::class, 'destroy'])->whereUuid('reorderRule')->middleware('can:inventory.manage');
    Route::get('replenishment-settings', [ReplenishmentSettingsController::class, 'show'])->middleware('can:inventory.view');
    Route::patch('replenishment-settings', [ReplenishmentSettingsController::class, 'update'])->middleware('can:inventory.manage');

    // SC7: shelf / bin locations, home locations of variants, put-away lists.
    Route::get('stores/{store}/locations', [LocationController::class, 'index'])->whereUuid('store')->middleware('can:inventory.view');
    Route::post('stores/{store}/locations', [LocationController::class, 'store'])->whereUuid('store')->middleware('can:inventory.manage');
    Route::post('stores/{store}/locations/generate', [LocationController::class, 'generate'])->whereUuid('store')->middleware('can:inventory.manage');
    Route::patch('stores/{store}/locations/{location}', [LocationController::class, 'update'])->whereUuid(['store', 'location'])->middleware('can:inventory.manage');
    Route::delete('stores/{store}/locations/{location}', [LocationController::class, 'destroy'])->whereUuid(['store', 'location'])->middleware('can:inventory.manage');
    Route::get('variant-locations', [LocationController::class, 'variantLocations'])->middleware('can:inventory.view');
    Route::post('variant-locations/bulk', [LocationController::class, 'bulkAssign'])->middleware('can:inventory.manage');
    Route::put('variants/{variant}/locations', [LocationController::class, 'saveVariantLocations'])->whereUuid('variant')->middleware('can:inventory.manage');
    Route::get('transfers/{transfer}/put-away', [PutAwayController::class, 'transfer'])->middleware('can:inventory.view');

    // ST1: stocktake sessions. Reading needs inventory.view or inventory.stocktake (checked in the controller).
    Route::get('stocktakes', [StocktakeController::class, 'index']);
    Route::post('stocktakes', [StocktakeController::class, 'store'])->middleware('can:inventory.stocktake');
    Route::get('stocktakes/{stocktake}', [StocktakeController::class, 'show'])->whereUuid('stocktake');
    Route::get('stocktakes/{stocktake}/lines', [StocktakeController::class, 'lines'])->whereUuid('stocktake');
    Route::put('stocktakes/{stocktake}/lines', [StocktakeController::class, 'count'])->whereUuid('stocktake')->middleware('can:inventory.stocktake');
    Route::post('stocktakes/{stocktake}/scan', [StocktakeController::class, 'scan'])->whereUuid('stocktake')->middleware('can:inventory.stocktake');
    Route::delete('stocktakes/{stocktake}/lines/{lineId}/count', [StocktakeController::class, 'clear'])->whereUuid(['stocktake', 'lineId'])->middleware('can:inventory.stocktake');
    Route::post('stocktakes/{stocktake}/start', [StocktakeController::class, 'start'])->whereUuid('stocktake')->middleware(['can:inventory.stocktake', 'idempotent:optional']);
    Route::post('stocktakes/{stocktake}/post', [StocktakeController::class, 'post'])->whereUuid('stocktake')->middleware(['can:inventory.adjust', 'idempotent:optional']);
    Route::post('stocktakes/{stocktake}/cancel', [StocktakeController::class, 'cancel'])->whereUuid('stocktake')->middleware(['can:inventory.stocktake', 'idempotent:optional']);
});
