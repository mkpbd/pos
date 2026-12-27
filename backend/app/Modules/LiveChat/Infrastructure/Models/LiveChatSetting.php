<?php

namespace App\Modules\LiveChat\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Table;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * LC1a: an organization's live chat settings (no row = off).
 *
 * @property string $id
 * @property string $organization_id
 * @property bool $enabled
 * @property ?string $greeting
 * @property ?string $greeting_bn
 * @property array<string, array{0: string, 1: string}|null>|null $hours null = always open (Domain\OpeningHours)
 * @property ?string $away_message
 * @property ?string $away_message_bn
 * @property list<array{shortcut: string, text: string, text_bn: ?string}>|null $quick_replies
 * @property ?string $updated_by
 */
#[Table('live_chat_settings')]
#[Fillable(['organization_id', 'enabled', 'greeting', 'greeting_bn', 'hours', 'away_message', 'away_message_bn', 'quick_replies', 'updated_by'])]
class LiveChatSetting extends Model
{
    use BelongsToOrganization, HasUuids;

    protected $attributes = ['enabled' => false];

    protected function casts(): array
    {
        return ['enabled' => 'boolean', 'hours' => 'array', 'quick_replies' => 'array'];
    }
}
