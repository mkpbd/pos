<?php

namespace App\Modules\LiveChat\Application\Actions;

use App\Modules\LiveChat\Infrastructure\Models\LiveChat;
use App\Modules\LiveChat\Infrastructure\Models\LiveChatMessage;
use Illuminate\Support\Facades\DB;

/**
 * LC1a: adds a message to a chat. The chat's row is locked, so two people writing at once get
 * numbers of their own; the same `client_id` sent again changes nothing. A message opens a
 * closed chat again; the first member of staff to answer takes a chat nobody has.
 */
final class AppendMessage
{
    /** @param array<string, mixed>|null $attachment */
    public function __invoke(LiveChat $chat, string $role, string $body, string $clientId, ?string $userId = null, ?array $attachment = null): LiveChatMessage
    {
        return DB::transaction(function () use ($chat, $role, $body, $clientId, $userId, $attachment) {
            /** @var LiveChat $locked */
            $locked = LiveChat::query()->lockForUpdate()->findOrFail($chat->id);
            $sent = $locked->messages()->where('client_id', $clientId)->first();
            if ($sent !== null) {
                $chat->setRawAttributes($locked->getAttributes(), true);

                return $sent;
            }

            $now = now();
            $position = $locked->last_position + 1;
            $message = $locked->messages()->create([
                'organization_id' => $locked->organization_id,
                'position' => $position,
                'role' => $role,
                'user_id' => $userId,
                'client_id' => $clientId,
                'body' => $body,
                'attachment' => $attachment,
                'created_at' => $now,
            ]);

            $locked->last_position = $position;
            $locked->last_message_at = $now;
            if ($role === LiveChatMessage::SHOPPER) {
                $locked->shopper_position = $position;
            } else {
                $locked->assigned_to ??= $userId;
            }
            $locked->status = LiveChat::OPEN;
            $locked->closed_at = null;
            $locked->closed_by = null;
            $locked->save();
            $chat->setRawAttributes($locked->getAttributes(), true);

            return $message;
        });
    }
}
