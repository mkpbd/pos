<?php

use App\Modules\Products\Presentation\Http\Controllers\KitComponentController;
use App\Modules\Products\Presentation\Http\Controllers\ProductController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth:sanctum', 'tenant'])->group(function () {
    // ST1: in-store barcodes and label data (before products/{product}).
    Route::post('products/barcodes/generate', [ProductController::class, 'generateBarcodes'])->middleware('can:products.manage');
    Route::get('products/labels', [ProductController::class, 'labels'])->middleware('can:products.view');
    Route::get('products/lookup', [ProductController::class, 'lookup'])->middleware('can:products.view');
    // How many products use each catalog record (Catalog page; before products/{product}).
    Route::get('products/catalog-usage', [ProductController::class, 'catalogUsage'])->middleware('can:products.view');
    // SC9: a kit variant's bill of materials.
    Route::get('products/variants/{variant}/components', [KitComponentController::class, 'show'])->whereUuid('variant')->middleware('can:products.view');
    Route::put('products/variants/{variant}/components', [KitComponentController::class, 'update'])->whereUuid('variant')->middleware('can:products.manage');
    Route::get('products', [ProductController::class, 'index'])->middleware('can:products.view');
    Route::post('products', [ProductController::class, 'store'])->middleware('can:products.manage');
    Route::post('products/bulk', [ProductController::class, 'bulkUpdate'])->middleware('can:products.manage');
    Route::post('products/bulk-archive', [ProductController::class, 'bulkArchive'])->middleware('can:products.manage');
    Route::get('products/{product}', [ProductController::class, 'show'])->middleware('can:products.view');
    Route::put('products/{product}', [ProductController::class, 'update'])->middleware('can:products.manage');
    Route::delete('products/{product}', [ProductController::class, 'destroy'])->middleware('can:products.manage');
    // PD1: hard delete (archiving is DELETE products/{product}).
    Route::get('products/{productId}/permanent', [ProductController::class, 'forceDestroyCheck'])->whereUuid('productId')->middleware('can:products.manage');
    Route::delete('products/{productId}/permanent', [ProductController::class, 'forceDestroy'])->whereUuid('productId')->middleware('can:products.manage');
    Route::post('products/{productId}/restore', [ProductController::class, 'restore'])->whereUuid('productId')->middleware('can:products.manage');
    // P1a: the variant grid and photos by colour.
    Route::put('products/{product}/variants', [ProductController::class, 'saveVariants'])->middleware('can:products.manage');
    Route::put('products/{product}/option-images', [ProductController::class, 'saveOptionImages'])->middleware('can:products.manage');
    Route::post('products/{product}/images', [ProductController::class, 'addImage'])->middleware('can:products.manage');
    Route::put('products/{product}/images/order', [ProductController::class, 'reorderImages'])->middleware('can:products.manage');
    Route::delete('products/{product}/images/{imageId}', [ProductController::class, 'removeImage'])->whereUuid('imageId')->middleware('can:products.manage');
});
