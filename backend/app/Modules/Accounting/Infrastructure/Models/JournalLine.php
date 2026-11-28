<?php

namespace App\Modules\Accounting\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Table;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use LogicException;

/**
 * One line of a journal: a debit or a credit (never both) on an account. Append-only.
 *
 * @property string $id
 * @property string $journal_id
 * @property string $organization_id
 * @property string $account_id
 * @property ?string $branch_id
 * @property string $debit
 * @property string $credit
 * @property ?string $description
 * @property ?string $party_type
 * @property ?string $party_id
 * @property int $position
 */
#[Table(timestamps: false)]
#[Fillable(['id', 'journal_id', 'organization_id', 'account_id', 'branch_id', 'debit', 'credit', 'description', 'party_type', 'party_id', 'position'])]
class JournalLine extends Model
{
    use BelongsToOrganization, HasUuids;

    protected function casts(): array
    {
        return ['debit' => 'decimal:2', 'credit' => 'decimal:2', 'position' => 'integer'];
    }

    protected static function booted(): void
    {
        static::updating(fn () => throw new LogicException('Journal lines are append-only.'));
        static::deleting(fn () => throw new LogicException('Journal lines are append-only.'));
    }
}
