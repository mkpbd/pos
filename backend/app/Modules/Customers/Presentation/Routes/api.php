<?php

use App\Modules\Customers\Presentation\Http\Controllers\CustomerBulkController;
use App\Modules\Customers\Presentation\Http\Controllers\CustomerController;
use App\Modules\Customers\Presentation\Http\Controllers\CustomerGroupController;
use App\Modules\Customers\Presentation\Http\Controllers\CustomerWebActivityController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth:sanctum', 'tenant'])->group(function () {
    Route::get('customer-groups', [CustomerGroupController::class, 'index'])->middleware('can:customers.view');
    Route::post('customer-groups', [CustomerGroupController::class, 'store'])->middleware('can:customers.manage');
    Route::patch('customer-groups/{customerGroup}', [CustomerGroupController::class, 'update'])->middleware('can:customers.manage');
    Route::delete('customer-groups/{customerGroup}', [CustomerGroupController::class, 'destroy'])->middleware('can:customers.manage');

    Route::get('customers', [CustomerController::class, 'index'])->middleware('can:customers.view');
    // CU1: the customers selected on the list.
    Route::post('customers/bulk/group', [CustomerBulkController::class, 'group'])->middleware('can:customers.manage');
    Route::post('customers/bulk/message', [CustomerBulkController::class, 'message'])->middleware(['can:customers.manage', 'throttle:10,1', 'idempotent']);
    Route::post('customers', [CustomerController::class, 'store'])->middleware('can:customers.create');
    Route::get('customers/{customer}', [CustomerController::class, 'show'])->middleware('can:customers.view');
    Route::get('customers/{customer}/web-activity', CustomerWebActivityController::class)->middleware('can:customers.view');
    Route::patch('customers/{customer}', [CustomerController::class, 'update'])->middleware('can:customers.manage');
    // R1: due reminder by SMS now (customers.manage or payments.collect, checked in the controller).
    Route::post('customers/{customer}/due-reminder', [CustomerController::class, 'dueReminder'])->middleware('throttle:due-reminder');
    Route::delete('customers/{customer}', [CustomerController::class, 'destroy'])->middleware('can:customers.manage');
    Route::post('customers/{customerId}/restore', [CustomerController::class, 'restore'])->whereUuid('customerId')->middleware('can:customers.manage');
});
