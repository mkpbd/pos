<?php

use App\Modules\Webhooks\Presentation\Http\Controllers\WebhookController;
use Illuminate\Support\Facades\Route;

// WH1: Settings → Webhooks (endpoints, signing secret, test event, delivery log, retry).
Route::prefix('webhooks')->middleware(['auth:sanctum', 'tenant', 'can:webhooks.manage'])->group(function () {
    Route::get('/', [WebhookController::class, 'index']);
    Route::post('/', [WebhookController::class, 'store']);
    Route::get('deliveries/{delivery}', [WebhookController::class, 'delivery'])->whereUuid('delivery');
    Route::post('deliveries/{delivery}/retry', [WebhookController::class, 'retry'])->whereUuid('delivery');
    Route::patch('{endpoint}', [WebhookController::class, 'update'])->whereUuid('endpoint');
    Route::delete('{endpoint}', [WebhookController::class, 'destroy'])->whereUuid('endpoint');
    Route::post('{endpoint}/secret', [WebhookController::class, 'rotateSecret'])->whereUuid('endpoint');
    Route::post('{endpoint}/test', [WebhookController::class, 'test'])->whereUuid('endpoint')->middleware('throttle:webhook-test');
    Route::get('{endpoint}/deliveries', [WebhookController::class, 'deliveries'])->whereUuid('endpoint');
});
