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
 * @property ?string $updated_by
 */
#[Table('live_chat_settings')]
#[Fillable(['organization_id', 'enabled', 'greeting', 'greeting_bn', 'updated_by'])]
class LiveChatSetting extends Model
{
    use BelongsToOrganization, HasUuids;

    protected $attributes = ['enabled' => false];

    protected function casts(): array
    {
        return ['enabled' => 'boolean'];
    }
}
