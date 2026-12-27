<?php

namespace App\Modules\LiveChat\Application\Queries;

use App\Modules\LiveChat\Infrastructure\Models\LiveChat;
use App\Modules\LiveChat\Infrastructure\Models\LiveChatMessage;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;

/**
 * LC1b: a signed-in shopper's own chats (My account). Chats staff only matched by phone number
 * are not theirs: nobody proved it.
 */
final class ShopperHistory
{
    public function __construct(private readonly ChatCards $cards) {}

    /** @return LengthAwarePaginator<int, LiveChat> */
    public function list(string $customerId, int $perPage = 10): LengthAwarePaginator
    {
        return $this->own($customerId)->orderByDesc('last_message_at')->orderByDesc('id')->paginate($perPage);
    }

    /**
     * @param  list<LiveChat>  $chats
     * @return array<string, array<string, mixed>> keyed by chat id
     */
    public function rows(array $chats): array
    {
        $last = LiveChatMessage::lastOf(array_map(fn (LiveChat $c) => $c->id, $chats));

        return array_column(array_map(fn (LiveChat $c) => self::row($c, $last[$c->id] ?? null), $chats), null, 'id');
    }

    /**
     * One of the shopper's chats: its newest messages, or those before one (oldest first).
     *
     * @return array<string, mixed>
     */
    public function thread(string $customerId, string $chatId, ?int $before): array
    {
        /** @var LiveChat $chat */
        $chat = $this->own($customerId)->findOrFail($chatId);
        $messages = $chat->messages()->when($before !== null, fn ($q) => $q->where('position', '<', $before))
            ->orderByDesc('position')->limit(ChatInbox::PAGE)->get()->reverse()->values();

        return self::row($chat, null) + [
            'messages' => $this->messages($chat, $messages->all()),
            'has_older' => $messages->isNotEmpty() && $messages->first()->position > 1,
        ];
    }

    /**
     * Messages as the shopper sees them: not who of the staff wrote.
     *
     * @param  list<LiveChatMessage>  $messages
     * @return list<array<string, mixed>>
     */
    public function messages(LiveChat $chat, array $messages): array
    {
        $cards = $this->cards->of($messages, $chat);

        return array_map(fn (LiveChatMessage $m) => [
            'id' => $m->id,
            'position' => $m->position,
            'role' => $m->role,
            'text' => $m->body,
            'card' => $cards[$m->id] ?? null,
            'created_at' => $m->created_at->toIso8601String(),
        ], $messages);
    }

    /** @return Builder<LiveChat> */
    private function own(string $customerId): Builder
    {
        return LiveChat::query()->where('customer_id', $customerId)->where('signed_in', true);
    }

    /** @return array<string, mixed> */
    private static function row(LiveChat $chat, ?LiveChatMessage $last): array
    {
        return [
            'id' => $chat->id,
            'status' => $chat->status,
            'started_at' => $chat->started_at->toIso8601String(),
            'last_message_at' => $chat->last_message_at->toIso8601String(),
        ] + ($last === null ? [] : ['preview' => $last->preview(), 'last_role' => $last->role, 'last_card' => $last->attachment['type'] ?? null]);
    }
}
