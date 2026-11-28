<?php

namespace App\Modules\Accounting\Application\Actions;

use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * ACC1: lines typed by a person (manual and opening journals) → writer lines. Accounts must be
 * the organization's and active (ACCOUNT_INACTIVE); a party must be the organization's customer
 * or supplier; each line has a positive debit or credit.
 */
class ManualLines
{
    /** Shape rules for `lines.*` (prefix e.g. "lines"). */
    public static function rules(string $prefix = 'lines', int $min = 2): array
    {
        $amount = ['nullable', 'numeric', 'min:0', 'max:9999999999999999', 'decimal:0,2'];

        return [
            $prefix => ['required', 'array', "min:{$min}", 'max:500'],
            "{$prefix}.*.account_id" => ['required', 'uuid'],
            "{$prefix}.*.debit" => $amount,
            "{$prefix}.*.credit" => $amount,
            "{$prefix}.*.description" => ['nullable', 'string', 'max:255'],
            "{$prefix}.*.party" => ['nullable', 'array'],
            "{$prefix}.*.party.type" => ['required_with:'.$prefix.'.*.party', 'in:customer,supplier'],
            "{$prefix}.*.party.id" => ['required_with:'.$prefix.'.*.party', 'uuid'],
        ];
    }

    /**
     * @param  list<array<string, mixed>>  $input
     * @return list<array{account_id: string, debit: string, credit: string, branch_id: ?string, description: ?string, party_type: ?string, party_id: ?string}>
     */
    public function resolve(string $organizationId, array $input, ?string $branchId, bool $skipZero = false): array
    {
        $accountIds = array_values(array_unique(array_map(fn (array $l) => (string) $l['account_id'], $input)));
        $accounts = DB::table('accounts')->where('organization_id', $organizationId)->whereIn('id', $accountIds)
            ->get(['id', 'code', 'is_active'])->keyBy('id');

        $lines = [];
        foreach (array_values($input) as $i => $line) {
            $account = $accounts[(string) $line['account_id']] ?? null;
            if ($account === null) {
                throw ValidationException::withMessages(["lines.{$i}.account_id" => ['The selected account is invalid.']]);
            }
            if (! $account->is_active) {
                throw new BusinessRuleViolation('ACCOUNT_INACTIVE', "Account {$account->code} is inactive.", ['line' => $i]);
            }

            $debit = Decimal::round((string) ($line['debit'] ?? '0'), 2);
            $credit = Decimal::round((string) ($line['credit'] ?? '0'), 2);
            if ($skipZero && Decimal::isZero($debit) && Decimal::isZero($credit)) {
                continue;
            }
            if (Decimal::isZero($debit) === Decimal::isZero($credit)) {
                throw ValidationException::withMessages(["lines.{$i}.debit" => ['Enter either a debit or a credit.']]);
            }

            $party = $line['party'] ?? null;
            if (is_array($party)) {
                $table = $party['type'] === 'customer' ? 'customers' : 'suppliers';
                if (! DB::table($table)->where('organization_id', $organizationId)->where('id', $party['id'])->exists()) {
                    throw ValidationException::withMessages(["lines.{$i}.party.id" => ['The selected party is invalid.']]);
                }
            }

            $lines[] = [
                'account_id' => (string) $account->id,
                'debit' => $debit,
                'credit' => $credit,
                'branch_id' => $branchId,
                'description' => isset($line['description']) && trim((string) $line['description']) !== '' ? trim((string) $line['description']) : null,
                'party_type' => is_array($party) ? (string) $party['type'] : null,
                'party_id' => is_array($party) ? (string) $party['id'] : null,
            ];
        }

        return $lines;
    }
}
