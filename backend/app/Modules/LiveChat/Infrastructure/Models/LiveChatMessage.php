<?php

namespace App\Modules\LiveChat\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Table;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * LC1a: one message of a live chat.
 *
 * @property string $id
 * @property string $chat_id
 * @property string $organization_id
 * @property int $position 1, 2, 3, … within the chat
 * @property string $role shopper | staff
 * @property ?string $user_id
 * @property string $client_id
 * @property string $body
 * @property array<string, mixed>|null $attachment {type: product|order, id} or {type: image, path, width, height}
 * @property CarbonImmutable $created_at
 */
#[Table('live_chat_messages', timestamps: false)]
#[Fillable(['organization_id', 'chat_id', 'position', 'role', 'user_id', 'client_id', 'body', 'attachment', 'created_at'])]
class LiveChatMessage extends Model
{
    use BelongsToOrganization, HasUuids;

    public const SHOPPER = 'shopper';

    public const STAFF = 'staff';

    public const PREVIEW_LENGTH = 90;

    protected function casts(): array
    {
        return ['position' => 'integer', 'attachment' => 'array', 'created_at' => 'immutable_datetime'];
    }

    /**
     * The newest message of each chat.
     *
     * @param  list<string>  $chatIds
     * @return array<string, self> keyed by chat id
     */
    public static function lastOf(array $chatIds): array
    {
        return self::query()
            ->join('live_chats', fn ($join) => $join->on('live_chats.id', '=', 'live_chat_messages.chat_id')->on('live_chats.last_position', '=', 'live_chat_messages.position'))
            ->whereIn('live_chat_messages.chat_id', $chatIds)
            ->get(['live_chat_messages.chat_id', 'live_chat_messages.role', 'live_chat_messages.body', 'live_chat_messages.attachment'])->keyBy('chat_id')->all();
    }

    /** The first words, for lists; null when the message is only a card. */
    public function preview(): ?string
    {
        $text = trim((string) preg_replace('/\s+/u', ' ', $this->body));

        return match (true) {
            $text === '' => null,
            mb_strlen($text) > self::PREVIEW_LENGTH => rtrim(mb_substr($text, 0, self::PREVIEW_LENGTH - 1)).'…',
            default => $text,
        };
    }
}
