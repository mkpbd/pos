<?php

namespace App\Modules\LiveChat\Application\Queries;

use App\Modules\Customers\Application\Contracts\CustomerDirectory;
use App\Modules\LiveChat\Infrastructure\Models\LiveChat;
use App\Modules\LiveChat\Infrastructure\Models\LiveChatMessage;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;

/**
 * LC1a: the chats as staff see them — the list, one chat with its messages, and how many wait.
 */
final class ChatInbox
{
    /** Messages given at once in one chat. */
    public const PAGE = 100;

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly UserDirectory $users,
        private readonly CustomerDirectory $customers,
        private readonly ChatCards $cards,
    ) {}

    /**
     * @param  array{status?: ?string, assigned?: ?string, search?: ?string}  $filters
     * @return LengthAwarePaginator<int, LiveChat>
     */
    public function list(array $filters, string $userId, int $perPage): LengthAwarePaginator
    {
        $query = LiveChat::query()->where('status', $filters['status'] ?? LiveChat::OPEN)
            ->when(($filters['assigned'] ?? null) === 'mine', fn (Builder $q) => $q->where('assigned_to', $userId))
            ->when(($filters['assigned'] ?? null) === 'none', fn (Builder $q) => $q->whereNull('assigned_to'));

        $search = trim((string) ($filters['search'] ?? ''));
        if ($search !== '') {
            $like = '%'.addcslashes(mb_strtolower($search), '\\%_').'%';
            $query->where(fn (Builder $q) => $q->whereRaw('lower(name) like ?', [$like])->orWhere('phone', 'like', $like));
        }

        return $query->orderByDesc('last_message_at')->orderByDesc('id')->paginate($perPage);
    }

    /** Open chats with something new from the shopper: this person's and those nobody has. */
    public function waiting(string $userId): int
    {
        return LiveChat::query()->where('status', LiveChat::OPEN)
            ->whereColumn('shopper_position', '>', 'staff_read_position')
            ->where(fn (Builder $q) => $q->whereNull('assigned_to')->orWhere('assigned_to', $userId))
            ->count();
    }

    /**
     * @param  list<LiveChat>  $chats
     * @return list<array<string, mixed>>
     */
    public function rows(array $chats, bool $withCustomers): array
    {
        if ($chats === []) {
            return [];
        }
        $organizationId = $this->tenant->requireOrganization();
        $names = $this->names(array_map(fn (LiveChat $c) => $c->assigned_to, $chats));
        $customerIds = array_values(array_unique(array_filter(array_map(fn (LiveChat $c) => $c->customer_id, $chats))));
        $customers = $withCustomers && $customerIds !== [] ? $this->customers->summaries($organizationId, $customerIds) : [];
        $last = LiveChatMessage::lastOf(array_map(fn (LiveChat $c) => $c->id, $chats));

        return array_map(fn (LiveChat $c) => [
            'id' => $c->id,
            'name' => $c->name,
            'phone' => $c->phone,
            'language' => $c->language,
            'status' => $c->status,
            'signed_in' => $c->signed_in,
            'customer' => isset($customers[$c->customer_id]) ? ['id' => $c->customer_id, 'name' => $customers[$c->customer_id]['name'], 'code' => $customers[$c->customer_id]['code']] : null,
            'assignee' => $c->assigned_to === null ? null : ['id' => $c->assigned_to, 'name' => $names[$c->assigned_to] ?? null],
            'unread' => $c->isUnread(),
            'preview' => isset($last[$c->id]) ? $last[$c->id]->preview() : null,
            'last_card' => $last[$c->id]->attachment['type'] ?? null,
            'last_role' => $last[$c->id]->role ?? null,
            'last_position' => $c->last_position,
            'started_at' => $c->started_at->toIso8601String(),
            'last_message_at' => $c->last_message_at->toIso8601String(),
            'closed_at' => $c->closed_at?->toIso8601String(),
        ], $chats);
    }

    /**
     * The chat and its messages, oldest first: the newest ones, those after a message, or those
     * before one (`has_older`: there are more before the first).
     *
     * @return array<string, mixed>
     */
    public function thread(LiveChat $chat, bool $withCustomers, int $after = 0, ?int $before = null): array
    {
        $messages = $chat->messages()
            ->where('position', '>', $after)
            ->when($before !== null, fn ($q) => $q->where('position', '<', $before))
            ->orderByDesc('position')->limit(self::PAGE)->get()->reverse()->values();

        return $this->rows([$chat], $withCustomers)[0] + [
            'messages' => $this->messages($messages->all()),
            'has_older' => $messages->isNotEmpty() && $messages->first()->position > $after + 1,
        ];
    }

    /**
     * @param  list<LiveChatMessage>  $messages
     * @return list<array<string, mixed>>
     */
    public function messages(array $messages): array
    {
        $names = $this->names(array_map(fn (LiveChatMessage $m) => $m->user_id, $messages));
        $cards = $this->cards->of($messages);

        return array_map(fn (LiveChatMessage $m) => [
            'id' => $m->id,
            'position' => $m->position,
            'role' => $m->role,
            'text' => $m->body,
            'card' => $cards[$m->id] ?? null,
            'author' => $m->user_id === null ? null : ($names[$m->user_id] ?? null),
            'created_at' => $m->created_at->toIso8601String(),
        ], $messages);
    }

    /**
     * @param  list<?string>  $ids
     * @return array<string, string>
     */
    private function names(array $ids): array
    {
        $ids = array_values(array_unique(array_filter($ids)));

        return $ids === [] ? [] : $this->users->names($this->tenant->requireOrganization(), $ids);
    }
}
