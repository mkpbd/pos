<?php

namespace App\Modules\LiveChat\Presentation\Http\Controllers;

use App\Modules\CustomerAccounts\Infrastructure\Models\CustomerAccount;
use App\Modules\LiveChat\Application\Actions\ShopperChat;
use App\Modules\Shared\Application\Localization\LocaleContext;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Rule;

/**
 * LC1a: live chat of the online store (store host; guests and signed-in shoppers). The browser's
 * chat token travels in the header `X-Chat-Token`, so it never lands in an access log.
 */
class StoreLiveChatController
{
    public const TOKEN_HEADER = 'X-Chat-Token';

    public const MAX_LENGTH = 1000;

    private const TOKEN = '/^[A-Za-z0-9_-]{32,100}$/';

    /**
     * The shopper's live chat
     *
     * `?after=` (position) with the header `X-Chat-Token` → `{chat: {status: open|closed, name}|null,
     * messages: [{id, position, role: shopper|staff, text, created_at}]}`, oldest first, at most the
     * newest 100. An unknown token or another shopper's chat → `chat: null`; a signed-in shopper gets
     * their open chat also without a token.
     */
    public function current(Request $request, ShopperChat $chats): JsonResponse
    {
        $data = $request->validate(['after' => ['sometimes', 'integer', 'min:0', 'max:1000000']]);

        return ApiResponse::success($chats->current(self::token($request), self::customerId(), (int) ($data['after'] ?? 0)))
            ->header('Cache-Control', 'no-store, private');
    }

    /**
     * Send a live chat message
     *
     * `{message (≤ 1000), client_id (uuid, the same when it is sent again), language: en|bn, after?,
     * name?, phone?}` with the header `X-Chat-Token` (made by the browser before its first message).
     * A guest's first message needs `name` and a Bangladeshi mobile number (422 at the field). → as
     * `GET store/live-chat`. 409 LIVE_CHAT_OFF, 409 LIVE_CHAT_TOKEN (make a new token), 429.
     */
    public function send(Request $request, ShopperChat $chats): JsonResponse
    {
        $request->merge(['token' => self::token($request), 'message' => is_string($request->input('message')) ? trim($request->input('message')) : $request->input('message')]);
        $data = $request->validate([
            'token' => ['required', 'string'],
            'message' => ['required', 'string', 'max:'.self::MAX_LENGTH],
            'client_id' => ['required', 'uuid'],
            'language' => ['required', Rule::in(LocaleContext::SUPPORTED)],
            'after' => ['sometimes', 'integer', 'min:0', 'max:1000000'],
            'name' => ['sometimes', 'nullable', 'string', 'max:120'],
            'phone' => ['sometimes', 'nullable', 'string', 'max:32'],
        ]);

        return ApiResponse::success($chats->send(
            $data['token'],
            self::customerId(),
            $data['message'],
            strtolower($data['client_id']),
            $data['language'],
            ['name' => $data['name'] ?? null, 'phone' => $data['phone'] ?? null],
            (int) ($data['after'] ?? 0),
            (string) $request->ip(),
        ))->header('Cache-Control', 'no-store, private');
    }

    private static function token(Request $request): ?string
    {
        $token = $request->header(self::TOKEN_HEADER);

        return is_string($token) && preg_match(self::TOKEN, $token) === 1 ? $token : null;
    }

    private static function customerId(): ?string
    {
        $account = Auth::guard('customer')->user();

        return $account instanceof CustomerAccount ? $account->customer_id : null;
    }
}
