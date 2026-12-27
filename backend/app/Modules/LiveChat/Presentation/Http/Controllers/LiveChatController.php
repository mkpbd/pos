<?php

namespace App\Modules\LiveChat\Presentation\Http\Controllers;

use App\Modules\LiveChat\Application\Actions\StaffChats;
use App\Modules\LiveChat\Application\Queries\ChatInbox;
use App\Modules\LiveChat\Infrastructure\Models\LiveChat;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * LC1a: the staff inbox of the online store's live chat (live_chat.answer). The linked customer
 * is shown only with customers.view.
 */
class LiveChatController
{
    public function __construct(private readonly ChatInbox $inbox, private readonly StaffChats $chats) {}

    /**
     * Live chats
     *
     * `?status=open|closed (open)&assigned=mine|none&search= (name, phone)&page=&per_page=` →
     * `[{id, name, phone, language, status, signed_in, customer: {id, name, code}|null, assignee:
     * {id, name}|null, unread, preview, last_role, last_position, started_at, last_message_at,
     * closed_at}]`, the last written in first, 30 per page. `signed_in` false: the customer was found
     * by the phone number the guest typed.
     */
    public function index(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'status' => ['sometimes', 'nullable', 'in:open,closed'],
            'assigned' => ['sometimes', 'nullable', 'in:mine,none'],
            'search' => ['sometimes', 'nullable', 'string', 'max:120'],
            'per_page' => ['sometimes', 'integer', 'min:1', 'max:100'],
        ]);
        $page = $this->inbox->list($filters, $this->userId($request), (int) ($filters['per_page'] ?? 30));
        $rows = array_column($this->inbox->rows($page->items(), $request->user()->can('customers.view')), null, 'id');

        return ApiResponse::paginated($page, fn (LiveChat $c) => new JsonResource($rows[$c->id]));
    }

    /**
     * Live chats that wait
     *
     * `{count}`: open chats with something new from the shopper that are yours or nobody's.
     */
    public function waiting(Request $request): JsonResponse
    {
        return ApiResponse::success(['count' => $this->inbox->waiting($this->userId($request))]);
    }

    /**
     * Staff who may answer chats
     *
     * `[{id, name}]`
     */
    public function staff(): JsonResponse
    {
        $staff = $this->chats->assignable();

        return ApiResponse::success(array_map(fn (string $id, string $name) => ['id' => $id, 'name' => $name], array_keys($staff), array_values($staff)));
    }

    /**
     * One live chat
     *
     * `?after=` or `?before=` (position) → the row of the list plus `messages: [{id, position, role:
     * shopper|staff, text, author, created_at}]` (oldest first, at most 100) and `has_older`.
     */
    public function show(Request $request, LiveChat $liveChat): JsonResponse
    {
        $data = $request->validate([
            'after' => ['sometimes', 'integer', 'min:0', 'max:1000000'],
            'before' => ['sometimes', 'integer', 'min:1', 'max:1000000'],
        ]);

        return $this->thread($request, $liveChat, (int) ($data['after'] ?? 0), isset($data['before']) ? (int) $data['before'] : null);
    }

    /**
     * Answer a live chat
     *
     * `{message (≤ 1000), client_id (uuid, the same when it is sent again)}` → 201 the message. The
     * first to answer takes a chat nobody has; an answer opens a closed chat again.
     */
    public function reply(Request $request, LiveChat $liveChat): JsonResponse
    {
        $request->merge(['message' => is_string($request->input('message')) ? trim($request->input('message')) : $request->input('message')]);
        $data = $request->validate([
            'message' => ['required', 'string', 'max:'.StoreLiveChatController::MAX_LENGTH],
            'client_id' => ['required', 'uuid'],
        ]);
        $message = $this->chats->reply($liveChat, $data['message'], strtolower($data['client_id']), $this->userId($request));

        return ApiResponse::created($this->inbox->messages([$message])[0]);
    }

    /**
     * Mark a live chat read
     *
     * `{position}`: read up to this message.
     */
    public function read(Request $request, LiveChat $liveChat): JsonResponse
    {
        $data = $request->validate(['position' => ['required', 'integer', 'min:1']]);
        $this->chats->read($liveChat, (int) $data['position']);

        return $this->row($request, $liveChat);
    }

    /**
     * Give a live chat to someone
     *
     * `{user_id|null}`: someone who may answer chats, or nobody.
     */
    public function assign(Request $request, LiveChat $liveChat): JsonResponse
    {
        $data = $request->validate(['user_id' => ['present', 'nullable', 'uuid']]);
        $this->chats->assign($liveChat, $data['user_id'], $this->userId($request));

        return $this->row($request, $liveChat);
    }

    /**
     * Close a live chat
     *
     * It moves to *closed* and counts as read. Opens again when either side writes.
     */
    public function close(Request $request, LiveChat $liveChat): JsonResponse
    {
        $this->chats->close($liveChat, $this->userId($request));

        return $this->row($request, $liveChat);
    }

    /**
     * Open a closed live chat again
     */
    public function reopen(Request $request, LiveChat $liveChat): JsonResponse
    {
        $this->chats->reopen($liveChat);

        return $this->row($request, $liveChat);
    }

    private function row(Request $request, LiveChat $chat): JsonResponse
    {
        return ApiResponse::success($this->inbox->rows([$chat], $request->user()->can('customers.view'))[0]);
    }

    private function thread(Request $request, LiveChat $chat, int $after, ?int $before): JsonResponse
    {
        return ApiResponse::success($this->inbox->thread($chat, $request->user()->can('customers.view'), $after, $before));
    }

    private function userId(Request $request): string
    {
        return (string) $request->user()->getAuthIdentifier();
    }
}
