<?php

namespace App\Modules\Accounting\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * ACC2: a bank reconciliation of one money account against a statement (date and balance). A
 * draft's ticked journal lines (bank_reconciliation_lines) become reconciled for good when it is
 * finished; only the latest finished one of an account can be undone (back to draft).
 *
 * @property string $id
 * @property string $organization_id
 * @property string $account_id
 * @property Carbon $statement_date
 * @property string $statement_balance
 * @property string $status
 * @property ?string $finished_by
 * @property ?Carbon $finished_at
 * @property ?string $created_by
 * @property Carbon $created_at
 * @property Carbon $updated_at
 */
#[Fillable(['id', 'organization_id', 'account_id', 'statement_date', 'statement_balance', 'status', 'finished_by', 'finished_at', 'created_by'])]
class BankReconciliation extends Model
{
    use BelongsToOrganization, HasUuids;

    public const DRAFT = 'draft';

    public const FINISHED = 'finished';

    protected function casts(): array
    {
        return ['statement_date' => 'date:Y-m-d', 'statement_balance' => 'decimal:2', 'finished_at' => 'datetime'];
    }
}
