<?php

namespace App\Modules\Layaways\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * LAY1: how the organization runs layaways (one row, made on first read).
 *
 * @property string $id
 * @property bool $is_enabled
 * @property int $min_deposit_percent the deposit a new layaway needs, as % of its total (0 = any)
 * @property int $max_days how far ahead the due date may be
 * @property int $forfeit_percent what is kept of the deposits when a layaway is cancelled (the cashier may lower it)
 * @property int $reminder_days the SMS goes this many days before the due date (0 = on the day only)
 */
#[Fillable(['organization_id', 'is_enabled', 'min_deposit_percent', 'max_days', 'forfeit_percent', 'reminder_days'])]
class LayawaySettings extends Model
{
    use BelongsToOrganization, HasUuids;

    protected $table = 'layaway_settings';

    protected $attributes = [
        'is_enabled' => true,
        'min_deposit_percent' => 20,
        'max_days' => 30,
        'forfeit_percent' => 0,
        'reminder_days' => 3,
    ];

    protected function casts(): array
    {
        return [
            'is_enabled' => 'boolean',
            'min_deposit_percent' => 'integer',
            'max_days' => 'integer',
            'forfeit_percent' => 'integer',
            'reminder_days' => 'integer',
        ];
    }

    public static function forOrganization(string $organizationId): self
    {
        return static::query()->firstOrCreate(['organization_id' => $organizationId]);
    }
}
