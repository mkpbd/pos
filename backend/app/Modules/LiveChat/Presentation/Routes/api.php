<?php

use App\Modules\LiveChat\Presentation\Http\Controllers\LiveChatController;
use App\Modules\LiveChat\Presentation\Http\Controllers\LiveChatSettingsController;
use App\Modules\LiveChat\Presentation\Http\Controllers\StoreLiveChatController;
use Illuminate\Support\Facades\Route;

// LC1a: the shopper's side (store host, guests and signed-in shoppers; never cached).
Route::middleware(['storefront', 'storefront.session', 'customer.active:optional'])->prefix('store/live-chat')->group(function () {
    // Asked every few seconds: counted by its own limit only, or a few shoppers behind one address would
    // use up the general one and lose the whole store.
    Route::get('/', [StoreLiveChatController::class, 'current'])->withoutMiddleware('throttle:api')->middleware('throttle:live-chat-poll')->name('store.live-chat.current');
    Route::post('messages', [StoreLiveChatController::class, 'send'])->middleware('throttle:live-chat')->name('store.live-chat.send');
});

// LC1a: the staff inbox.
Route::middleware(['auth:sanctum', 'tenant', 'can:live_chat.answer'])->prefix('live-chats')->group(function () {
    Route::get('/', [LiveChatController::class, 'index']);
    Route::get('waiting', [LiveChatController::class, 'waiting']);
    Route::get('staff', [LiveChatController::class, 'staff']);
    Route::whereUuid('liveChat')->group(function () {
        Route::get('{liveChat}', [LiveChatController::class, 'show']);
        Route::post('{liveChat}/messages', [LiveChatController::class, 'reply']);
        Route::post('{liveChat}/read', [LiveChatController::class, 'read']);
        Route::post('{liveChat}/assign', [LiveChatController::class, 'assign']);
        Route::post('{liveChat}/close', [LiveChatController::class, 'close']);
        Route::post('{liveChat}/reopen', [LiveChatController::class, 'reopen']);
    });
});

Route::middleware(['auth:sanctum', 'tenant', 'can:storefront.manage'])->prefix('storefront/live-chat')->group(function () {
    Route::get('settings', [LiveChatSettingsController::class, 'show']);
    Route::patch('settings', [LiveChatSettingsController::class, 'update']);
});
