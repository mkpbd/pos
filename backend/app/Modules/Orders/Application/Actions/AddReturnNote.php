<?php

namespace App\Modules\Orders\Application\Actions;

use App\Modules\Orders\Infrastructure\Models\OrderReturn;
use App\Modules\Orders\Infrastructure\Models\OrderReturnNote;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * WR1: a staff note on a web return (any status). Internal: the shopper never sees it. The
 * audit log records that a note was added and its text.
 */
class AddReturnNote
{
    public function __construct(private readonly AuditTrail $audit) {}

    public function add(OrderReturn $return, string $body, string $actorId): OrderReturnNote
    {
        return DB::transaction(function () use ($return, $body, $actorId) {
            $note = OrderReturnNote::query()->create([
                'organization_id' => $return->organization_id,
                'order_return_id' => $return->id,
                'body' => $body,
                'actor_user_id' => $actorId,
                'created_at' => CarbonImmutable::now(),
            ]);
            $this->audit->record('web_return.note_added', $return, new: ['note_id' => $note->id, 'body' => $body]);

            return $note;
        });
    }
}
