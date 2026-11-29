<?php

namespace App\Modules\Accounting\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Table;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;
use LogicException;

/**
 * A journal (voucher). Append-only (mirrors the PostgreSQL trigger): corrections are reversing
 * journals. Automatic journals carry their source (source_type, source_id, kind is the
 * idempotency key).
 *
 * @property string $id
 * @property string $organization_id
 * @property ?string $branch_id
 * @property string $number
 * @property Carbon $date
 * @property ?Carbon $document_date the document's own day when it was posted after a period lock (ACC2)
 * @property string $memo
 * @property ?string $source_type
 * @property ?string $source_id
 * @property ?string $source_number
 * @property string $kind
 * @property ?string $reverses_journal_id
 * @property ?string $created_by
 * @property Carbon $created_at
 */
#[Table(timestamps: false)]
#[Fillable([
    'id', 'organization_id', 'branch_id', 'number', 'date', 'document_date', 'memo', 'source_type', 'source_id', 'source_number',
    'kind', 'reverses_journal_id', 'created_by', 'created_at',
])]
class Journal extends Model
{
    use BelongsToOrganization, HasUuids;

    public const KINDS = ['post', 'reversal', 'manual', 'opening'];

    protected function casts(): array
    {
        return ['date' => 'date:Y-m-d', 'document_date' => 'date:Y-m-d', 'created_at' => 'datetime'];
    }

    /** @return HasMany<JournalLine, $this> */
    public function lines(): HasMany
    {
        return $this->hasMany(JournalLine::class)->orderBy('position');
    }

    protected static function booted(): void
    {
        static::updating(fn () => throw new LogicException('Journals are append-only.'));
        static::deleting(fn () => throw new LogicException('Journals are append-only.'));
    }
}
