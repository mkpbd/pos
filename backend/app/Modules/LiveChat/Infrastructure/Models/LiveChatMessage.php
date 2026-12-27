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
 * @property CarbonImmutable $created_at
 */
#[Table('live_chat_messages', timestamps: false)]
#[Fillable(['organization_id', 'chat_id', 'position', 'role', 'user_id', 'client_id', 'body', 'created_at'])]
class LiveChatMessage extends Model
{
    use BelongsToOrganization, HasUuids;

    public const SHOPPER = 'shopper';

    public const STAFF = 'staff';

    protected function casts(): array
    {
        return ['position' => 'integer', 'created_at' => 'immutable_datetime'];
    }
}
