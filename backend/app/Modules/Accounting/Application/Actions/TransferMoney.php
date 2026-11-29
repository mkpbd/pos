<?php

namespace App\Modules\Accounting\Application\Actions;

use App\Modules\Accounting\Application\Services\AccountingSettings;
use App\Modules\Accounting\Application\Services\JournalWriter;
use App\Modules\Accounting\Domain\AccountType;
use App\Modules\Accounting\Infrastructure\Models\Journal;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * ACC2: moves money between two money accounts (card settlement → bank, cash → bank deposit,
 * bank → cash in hand) as one manual journal with source type "transfer": Dr to / Cr from, and
 * with a fee Dr fee account (an expense) / Cr from. It goes through JournalWriter, so the
 * period lock applies.
 */
class TransferMoney
{
    public const SOURCE_TYPE = 'transfer';

    public function __construct(
        private readonly AccountingSettings $settings,
        private readonly JournalWriter $writer,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  array{date: string, from_account_id: string, to_account_id: string, amount: string|int|float, branch_id?: ?string, memo: string, fee_amount?: string|int|float|null, fee_account_id?: ?string}  $data
     *
     * @throws BusinessRuleViolation ACCOUNT_INACTIVE
     */
    public function __invoke(TenantUser $actor, string $organizationId, array $data): Journal
    {
        $this->settings->get($organizationId);
        $amount = Decimal::round((string) $data['amount'], 2);
        $fee = Decimal::round((string) ($data['fee_amount'] ?? '0'), 2);
        if (Decimal::compare($amount, '0') <= 0) {
            throw ValidationException::withMessages(['amount' => ['The amount must be greater than zero.']]);
        }
        if ($data['from_account_id'] === $data['to_account_id']) {
            throw ValidationException::withMessages(['to_account_id' => ['Choose two different accounts.']]);
        }

        $ids = array_filter([$data['from_account_id'], $data['to_account_id'], Decimal::compare($fee, '0') > 0 ? ($data['fee_account_id'] ?? null) : null]);
        $accounts = DB::table('accounts')->where('organization_id', $organizationId)->whereIn('id', $ids)
            ->get(['id', 'code', 'type', 'is_active', 'is_money'])->keyBy('id');

        foreach (['from_account_id', 'to_account_id'] as $field) {
            $account = $accounts[$data[$field]] ?? null;
            if ($account === null || ! $account->is_money) {
                throw ValidationException::withMessages([$field => ['Choose a money account.']]);
            }
            $this->assertActive($account);
        }

        $branchId = $data['branch_id'] ?? null;
        $memo = trim($data['memo']);
        $lines = [
            ['account_id' => $data['to_account_id'], 'debit' => $amount, 'credit' => '0.00', 'branch_id' => $branchId, 'description' => null],
            ['account_id' => $data['from_account_id'], 'debit' => '0.00', 'credit' => $amount, 'branch_id' => $branchId, 'description' => null],
        ];
        if (Decimal::compare($fee, '0') > 0) {
            $feeAccount = $accounts[$data['fee_account_id'] ?? ''] ?? null;
            if ($feeAccount === null || $feeAccount->type !== AccountType::EXPENSE) {
                throw ValidationException::withMessages(['fee_account_id' => ['Choose an expense account for the fee.']]);
            }
            $this->assertActive($feeAccount);
            $lines[] = ['account_id' => $feeAccount->id, 'debit' => $fee, 'credit' => '0.00', 'branch_id' => $branchId, 'description' => 'Transfer fee'];
            $lines[] = ['account_id' => $data['from_account_id'], 'debit' => '0.00', 'credit' => $fee, 'branch_id' => $branchId, 'description' => 'Transfer fee'];
        }

        return DB::transaction(function () use ($actor, $organizationId, $data, $branchId, $memo, $lines, $amount, $fee) {
            $journal = $this->writer->write($organizationId, [
                'branch_id' => $branchId,
                'date' => $data['date'],
                'memo' => $memo,
                'kind' => 'manual',
                'source_type' => self::SOURCE_TYPE,
                'created_by' => (string) $actor->getAuthIdentifier(),
            ], $lines);

            $this->audit->record('accounting.money_transferred', $journal, new: [
                'number' => $journal->number, 'date' => $data['date'], 'from_account_id' => $data['from_account_id'],
                'to_account_id' => $data['to_account_id'], 'amount' => $amount, 'fee_amount' => $fee, 'memo' => $memo,
            ]);

            return $journal;
        });
    }

    private function assertActive(object $account): void
    {
        if (! $account->is_active) {
            throw new BusinessRuleViolation('ACCOUNT_INACTIVE', "Account {$account->code} is inactive.");
        }
    }
}
