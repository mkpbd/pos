<?php

namespace App\Modules\LiveChat\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Table;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * LC1a: one live chat of a shopper with the shop's staff.
 *
 * @property string $id
 * @property string $organization_id
 * @property string $token_hash
 * @property ?string $customer_id
 * @property bool $signed_in the customer is the signed-in shopper; otherwise found by the typed phone
 * @property string $name
 * @property ?string $phone
 * @property string $language
 * @property string $status open | closed
 * @property ?string $assigned_to
 * @property int $last_position
 * @property int $shopper_position
 * @property int $staff_read_position
 * @property CarbonImmutable $started_at
 * @property CarbonImmutable $last_message_at
 * @property ?CarbonImmutable $closed_at
 * @property ?string $closed_by
 */
#[Table('live_chats', timestamps: false)]
#[Fillable([
    'organization_id', 'token_hash', 'customer_id', 'signed_in', 'name', 'phone', 'language', 'status', 'assigned_to',
    'last_position', 'shopper_position', 'staff_read_position', 'started_at', 'last_message_at', 'closed_at', 'closed_by',
])]
class LiveChat extends Model
{
    use BelongsToOrganization, HasUuids;

    public const OPEN = 'open';

    public const CLOSED = 'closed';

    protected $attributes = [
        'signed_in' => false,
        'language' => 'en',
        'status' => self::OPEN,
        'last_position' => 0,
        'shopper_position' => 0,
        'staff_read_position' => 0,
    ];

    protected function casts(): array
    {
        return [
            'signed_in' => 'boolean',
            'last_position' => 'integer',
            'shopper_position' => 'integer',
            'staff_read_position' => 'integer',
            'started_at' => 'immutable_datetime',
            'last_message_at' => 'immutable_datetime',
            'closed_at' => 'immutable_datetime',
        ];
    }

    /**
     * @return HasMany<LiveChatMessage, $this>
     */
    public function messages(): HasMany
    {
        return $this->hasMany(LiveChatMessage::class, 'chat_id');
    }

    public function isUnread(): bool
    {
        return $this->shopper_position > $this->staff_read_position;
    }

    public static function hashToken(string $token): string
    {
        return hash('sha256', $token);
    }
}
