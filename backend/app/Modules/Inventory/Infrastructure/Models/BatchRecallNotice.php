<?php

namespace App\Modules\Inventory\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Table;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * SC6: one recall text message to a customer phone (once per phone and recall). The phone is
 * kept masked; `phone_hash` (keyed) only tells phones apart.
 *
 * @property string $id
 * @property string $batch_id
 * @property int $recall_count
 * @property ?string $customer_id
 * @property string $phone_masked
 * @property ?string $sms_message_id
 * @property string $status queued | skipped | failed
 * @property Carbon $created_at
 */
#[Table('batch_recall_notices', timestamps: false)]
#[Fillable(['organization_id', 'batch_id', 'recall_count', 'customer_id', 'phone_masked', 'phone_hash', 'sms_message_id', 'status', 'created_by', 'created_at'])]
class BatchRecallNotice extends Model
{
    use BelongsToOrganization, HasUuids;

    protected function casts(): array
    {
        return ['recall_count' => 'integer', 'created_at' => 'datetime'];
    }
}
