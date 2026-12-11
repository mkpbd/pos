<?php

namespace App\Modules\Accounting\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * One account of an organization's chart. System accounts (system_key set) are the ones the
 * posting rules use: they can be renamed but not retyped or deleted.
 *
 * @property string $id
 * @property string $organization_id
 * @property string $code
 * @property string $name
 * @property string $type
 * @property ?string $parent_id
 * @property ?string $system_key
 * @property bool $is_active
 * @property bool $is_money
 * @property ?string $bank_name
 * @property ?string $account_number
 * @property ?string $bank_branch
 * @property ?string $statement_group ACC3b: statement head (null = default; see StatementGroup)
 * @property Carbon $created_at
 * @property Carbon $updated_at
 */
#[Fillable(['id', 'organization_id', 'code', 'name', 'type', 'parent_id', 'system_key', 'is_active', 'is_money', 'bank_name', 'account_number', 'bank_branch', 'statement_group'])]
class Account extends Model
{
    use BelongsToOrganization, HasUuids;

    protected function casts(): array
    {
        return ['is_active' => 'boolean', 'is_money' => 'boolean'];
    }

    /** ACC2: a bank account number as the API shows it — every character but the last 4 masked. */
    public static function maskNumber(?string $number): ?string
    {
        if ($number === null || $number === '') {
            return $number;
        }

        return str_repeat('*', max(0, mb_strlen($number) - 4)).mb_substr($number, -4);
    }
}
