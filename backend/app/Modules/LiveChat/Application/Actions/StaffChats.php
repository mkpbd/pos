<?php

namespace App\Modules\LiveChat\Application\Actions;

use App\Modules\LiveChat\Infrastructure\Models\LiveChat;
use App\Modules\LiveChat\Infrastructure\Models\LiveChatMessage;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * LC1a: what staff do with a chat — answer, mark read, give it to someone, close it, open it again.
 */
final class StaffChats
{
    public const PERMISSION = 'live_chat.answer';

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly UserDirectory $users,
        private readonly AppendMessage $append,
    ) {}

    public function reply(LiveChat $chat, string $body, string $clientId, string $userId): LiveChatMessage
    {
        return ($this->append)($chat, LiveChatMessage::STAFF, $body, $clientId, $userId);
    }

    /** Read up to this message; never backwards, never past the last one. */
    public function read(LiveChat $chat, int $position): void
    {
        LiveChat::query()->whereKey($chat->id)
            ->where('staff_read_position', '<', $position)->where('last_position', '>=', $position)
            ->update(['staff_read_position' => $position]);
        $chat->refresh();
    }

    public function assign(LiveChat $chat, ?string $userId, string $actorId): void
    {
        if ($userId !== null && $userId !== $actorId && ! isset($this->assignable()[$userId])) {
            throw ValidationException::withMessages(['user_id' => ['This person may not answer chats.']]);
        }
        $chat->update(['assigned_to' => $userId]);
    }

    public function close(LiveChat $chat, string $userId): void
    {
        DB::transaction(function () use ($chat, $userId) {
            /** @var LiveChat $locked */
            $locked = LiveChat::query()->lockForUpdate()->findOrFail($chat->id);
            if ($locked->status === LiveChat::OPEN) {
                // A closed chat is dealt with: it no longer counts as unread.
                $locked->update(['status' => LiveChat::CLOSED, 'closed_at' => now(), 'closed_by' => $userId, 'staff_read_position' => $locked->last_position]);
            }
            $chat->setRawAttributes($locked->getAttributes(), true);
        });
    }

    public function reopen(LiveChat $chat): void
    {
        $chat->update(['status' => LiveChat::OPEN, 'closed_at' => null, 'closed_by' => null]);
    }

    /**
     * Staff who may answer chats, by name.
     *
     * @return array<string, string>
     */
    public function assignable(): array
    {
        $organizationId = $this->tenant->requireOrganization();
        $ids = $this->users->withPermission($organizationId, self::PERMISSION)
            ->map(fn (Authenticatable $user) => (string) $user->getAuthIdentifier())->values()->all();
        $names = $this->users->names($organizationId, $ids);
        asort($names, SORT_NATURAL | SORT_FLAG_CASE);

        return $names;
    }
}
