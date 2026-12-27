<?php

namespace App\Modules\LiveChat\Presentation\Http\Controllers;

use App\Modules\CustomerAccounts\Infrastructure\Models\CustomerAccount;
use App\Modules\LiveChat\Application\Queries\ShopperHistory;
use App\Modules\LiveChat\Infrastructure\Models\LiveChat;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Facades\Auth;

/**
 * LC1b: the signed-in shopper's own live chats (My account).
 */
class AccountLiveChatController
{
    public function __construct(private readonly ShopperHistory $history) {}

    /**
     * My live chats
     *
     * `[{id, status: open|closed, started_at, last_message_at, preview, last_role, last_card}]`,
     * the last written in first, 10 per page.
     */
    public function index(): JsonResponse
    {
        $page = $this->history->list(self::customerId());
        $rows = $this->history->rows($page->items());

        return ApiResponse::paginated($page, fn (LiveChat $c) => new JsonResource($rows[$c->id]))->header('Cache-Control', 'no-store, private');
    }

    /**
     * One of my live chats
     *
     * `?before=` (position) → `{id, status, started_at, last_message_at, messages, has_older}`; the
     * messages as in `GET store/live-chat`, at most 100, oldest first. 404 for anyone else's.
     */
    public function show(Request $request, string $chat): JsonResponse
    {
        $data = $request->validate(['before' => ['sometimes', 'integer', 'min:1', 'max:1000000']]);

        return ApiResponse::success($this->history->thread(self::customerId(), $chat, isset($data['before']) ? (int) $data['before'] : null))
            ->header('Cache-Control', 'no-store, private');
    }

    private static function customerId(): string
    {
        /** @var CustomerAccount $account */
        $account = Auth::guard('customer')->user();

        return $account->customer_id;
    }
}
