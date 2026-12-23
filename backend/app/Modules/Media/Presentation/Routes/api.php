<?php

use App\Modules\Media\Presentation\Http\Controllers\MediaController;
use App\Modules\Media\Presentation\Http\Controllers\MediaFolderController;
use Illuminate\Support\Facades\Route;

// AC0: browsing (the picture picker of the content, store builder and web catalog editors) needs
// media.read — media.manage, cms.manage, storefront.manage or online_catalog.manage (MediaServiceProvider).
Route::get('media', [MediaController::class, 'index'])->middleware(['auth:sanctum', 'tenant', 'can:media.read']);
// MF1: the picker filters by folder too.
Route::get('media/folders', [MediaFolderController::class, 'index'])->middleware(['auth:sanctum', 'tenant', 'can:media.read']);

Route::middleware(['auth:sanctum', 'tenant', 'can:media.manage'])->group(function () {
    Route::post('media', [MediaController::class, 'store']);
    // MF1: folders (one level) and filing pictures in them.
    Route::post('media/folders', [MediaFolderController::class, 'store']);
    Route::patch('media/folders/{folder}', [MediaFolderController::class, 'update'])->whereUuid('folder');
    Route::delete('media/folders/{folder}', [MediaFolderController::class, 'destroy'])->whereUuid('folder');
    Route::post('media/move', [MediaController::class, 'move']);
    Route::patch('media/{media}', [MediaController::class, 'update'])->whereUuid('media');
    Route::delete('media/{media}', [MediaController::class, 'destroy'])->whereUuid('media');
    Route::get('media/{media}/usage', [MediaController::class, 'usage'])->whereUuid('media');
    // GD work on pictures up to 6000 × 6000 px: limited per user.
    Route::post('media/{media}/edit', [MediaController::class, 'edit'])->whereUuid('media')->middleware('throttle:30,1');
});
