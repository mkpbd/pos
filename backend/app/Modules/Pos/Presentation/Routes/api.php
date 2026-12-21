<?php

use App\Modules\Pos\Presentation\Http\Controllers\ApprovalController;
use App\Modules\Pos\Presentation\Http\Controllers\DrawerOpeningController;
use App\Modules\Pos\Presentation\Http\Controllers\ExchangeController;
use App\Modules\Pos\Presentation\Http\Controllers\HeldSaleController;
use App\Modules\Pos\Presentation\Http\Controllers\PosController;
use App\Modules\Pos\Presentation\Http\Controllers\TerminalController;
use Illuminate\Support\Facades\Route;

Route::prefix('pos')->middleware(['auth:sanctum', 'tenant', 'can:pos.sell'])->group(function () {
    Route::get('catalog', [PosController::class, 'catalog']);
    Route::get('lookup', [PosController::class, 'lookup']);
    Route::get('stock', [PosController::class, 'stock']);
    Route::get('salespeople', [PosController::class, 'salespeople']);
    Route::post('price', [PosController::class, 'price']);
    Route::post('checkout', [PosController::class, 'checkout'])->middleware('idempotent');
    // POS1c: exchanges at the till.
    Route::post('exchanges', [ExchangeController::class, 'store'])->middleware(['can:returns.create', 'idempotent']);

    Route::get('held', [HeldSaleController::class, 'index']);
    // PS-01: a retried hold replays instead of saving a second copy of the cart.
    Route::post('held', [HeldSaleController::class, 'store'])->middleware('idempotent:optional');
    Route::get('held/{heldSale}', [HeldSaleController::class, 'show'])->whereUuid('heldSale');
    Route::delete('held/{heldSale}', [HeldSaleController::class, 'destroy'])->whereUuid('heldSale');

    // POS1d: the cash drawer opened without a sale.
    Route::post('drawer-openings', [DrawerOpeningController::class, 'store'])->middleware('idempotent');
});

// POS1a: manager approval by PIN (`pos.sell`; REG1: `register_close` also for `cash_registers.operate`
// — a register's operator may not sell; checked in the controller).
Route::prefix('pos')->middleware(['auth:sanctum', 'tenant'])->group(function () {
    Route::get('approvers', [ApprovalController::class, 'approvers']);
    Route::post('approvals', [ApprovalController::class, 'store'])->middleware('throttle:pos-approval');
});

// POS1d: no-sale drawer openings (`cash_registers.view` or `pos.no_sale`, checked in the controller).
Route::get('pos/drawer-openings', [DrawerOpeningController::class, 'index'])->middleware(['auth:sanctum', 'tenant']);

// POS1a: tills (devices set up for PIN sign-in).
Route::prefix('pos')->middleware(['auth:sanctum', 'tenant', 'can:pos.terminals.manage'])->group(function () {
    Route::get('terminals', [TerminalController::class, 'index']);
    Route::post('terminals', [TerminalController::class, 'store']);
    Route::delete('terminals/{terminal}', [TerminalController::class, 'destroy']);
});

// POS1a: this device's till and who can sign in at it (no sign-in needed; the till cookie).
Route::get('pos/terminal', [TerminalController::class, 'current'])->middleware('throttle:pos-terminal');
