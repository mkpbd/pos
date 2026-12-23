<?php

namespace App\Modules\Orders\Application\Actions;

use App\Modules\Orders\Infrastructure\Models\Order;
use App\Modules\Orders\Infrastructure\Models\OrderNote;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * WO3: a staff note on a web order (any status). Internal: the shopper never sees it. The
 * audit log records that a note was added and its text.
 */
class AddOrderNote
{
    public function __construct(private readonly AuditTrail $audit) {}

    public function add(Order $order, string $body, string $actorId): OrderNote
    {
        return DB::transaction(function () use ($order, $body, $actorId) {
            $note = OrderNote::query()->create([
                'organization_id' => $order->organization_id,
                'order_id' => $order->id,
                'body' => $body,
                'actor_user_id' => $actorId,
                'created_at' => CarbonImmutable::now(),
            ]);
            $this->audit->record('web_order.note_added', $order, new: ['note_id' => $note->id, 'body' => $body]);

            return $note;
        });
    }
}
