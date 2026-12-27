<?php

namespace App\Modules\LiveChat;

use App\Modules\Customers\Application\Services\MoveCustomerRows;
use App\Modules\LiveChat\Application\Contracts\StoreLiveChat;
use App\Modules\LiveChat\Application\Queries\LiveChatSettings;
use App\Modules\Shared\Infrastructure\Providers\ModuleServiceProvider;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;

/**
 * LC1: live chat between the online store's shoppers and the shop's staff. Both sides ask for
 * new messages (no websockets).
 */
class LiveChatServiceProvider extends ModuleServiceProvider
{
    public function register(): void
    {
        $this->app->bind(StoreLiveChat::class, LiveChatSettings::class);
        // CU1c: merging duplicate customers.
        MoveCustomerRows::register($this->app, 'live_chats');
    }

    public function boot(): void
    {
        parent::boot();

        RateLimiter::for('live-chat', fn (Request $request) => [
            Limit::perMinute(30)->by('live-chat-m|'.$request->ip()),
            Limit::perHour(400)->by('live-chat-h|'.$request->ip()),
        ]);
        // An open chat asks every 3 seconds. Many phones share one address on mobile data.
        RateLimiter::for('live-chat-poll', fn (Request $request) => [
            Limit::perMinute(60)->by('live-chat-p|'.$request->ip().'|'.hash('sha256', (string) $request->header('X-Chat-Token'))),
            Limit::perMinute(1200)->by('live-chat-pi|'.$request->ip()),
        ]);
        RateLimiter::for('live-chat-pictures', fn (Request $request) => Limit::perMinute(300)->by('live-chat-pic|'.$request->ip()));
    }

    protected function permissions(): array
    {
        return ['live_chat.answer' => 'Read and answer the online store\'s live chats, give them to colleagues and close them'];
    }
}
