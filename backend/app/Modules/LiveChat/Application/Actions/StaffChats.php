<?php

namespace App\Modules\LiveChat\Application\Actions;

use App\Modules\LiveChat\Application\Queries\ChatCards;
use App\Modules\LiveChat\Application\Services\ChatPictures;
use App\Modules\LiveChat\Infrastructure\Models\LiveChat;
use App\Modules\LiveChat\Infrastructure\Models\LiveChatMessage;
use App\Modules\Orders\Application\Contracts\ChatOrders;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Throwable;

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
        private readonly ChatCards $cards,
        private readonly ChatOrders $orders,
        private readonly ChatPictures $pictures,
    ) {}

    /** @param array<string, mixed>|null $attachment from product(), order() or a stored picture */
    public function reply(LiveChat $chat, string $body, string $clientId, string $userId, ?array $attachment = null): LiveChatMessage
    {
        return ($this->append)($chat, LiveChatMessage::STAFF, $body, $clientId, $userId, $attachment);
    }

    public function replyWithPicture(LiveChat $chat, string $body, string $clientId, string $userId, UploadedFile $image): LiveChatMessage
    {
        $picture = $this->pictures->store($image);
        try {
            $message = $this->reply($chat, $body, $clientId, $userId, $picture);
        } catch (Throwable $e) {
            $this->pictures->discard($picture);
            throw $e;
        }
        if (($message->attachment['path'] ?? null) !== ($picture['path'] ?? null)) {
            // Sent before: the first copy stays.
            $this->pictures->discard($picture);
        }

        return $message;
    }

    /** @return array{type: 'product', id: string} a product on sale in the store */
    public function product(string $productId): array
    {
        if ($this->cards->products([$productId]) === []) {
            throw ValidationException::withMessages(['product_id' => ['This product is not on sale in the store.']]);
        }

        return ['type' => 'product', 'id' => $productId];
    }

    /**
     * An order of the person in this chat (orders()).
     *
     * @param  list<string>|null  $branchIds
     * @return array{type: 'order', id: string}
     */
    public function order(LiveChat $chat, string $orderId, ?array $branchIds): array
    {
        if ($this->orders($chat, $branchIds, $orderId) === []) {
            throw ValidationException::withMessages(['order_id' => ['This order does not belong to this chat.']]);
        }

        return ['type' => 'order', 'id' => $orderId];
    }

    /**
     * @param  list<string>|null  $branchIds  the branches the member of staff may see (null: all)
     * @return list<array<string, mixed>>
     */
    public function orders(LiveChat $chat, ?array $branchIds, ?string $orderId = null): array
    {
        return $this->orders->pick($chat->signed_in ? $chat->customer_id : null, $chat->signed_in ? null : $chat->phone, $branchIds, $orderId);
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
