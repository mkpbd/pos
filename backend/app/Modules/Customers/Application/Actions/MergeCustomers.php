<?php

namespace App\Modules\Customers\Application\Actions;

use App\Modules\Customers\Application\Contracts\CustomerMergeStep;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Support\Changes;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Contracts\Container\Container;
use Illuminate\Support\Facades\DB;

/**
 * CU1c: merges a duplicate into the customer that is kept. It cannot be undone.
 *
 * - Everything the duplicate has — sales, payments, web orders, points, store credit, chats,
 *   notes… — moves to the kept customer (each module's CustomerMergeStep), so dues, points and
 *   credit add up by themselves. The two opening balances are added together.
 * - The kept customer's own details win; its blank ones are filled from the duplicate. CT1: that
 *   includes the duplicate's own credit limit, so a customer without credit (0) does not get the
 *   group's by the merge.
 * - The duplicate is archived with `merged_into_id` and can no longer be restored.
 * - Journals are not rewritten: account balances do not depend on the party, and posted lines
 *   keep the name the customer had when they were posted.
 */
class MergeCustomers
{
    private const FILLED = ['phone', 'email', 'address', 'tax_number', 'date_of_birth', 'customer_group_id', 'credit_limit'];

    public function __construct(private readonly Container $container, private readonly AuditTrail $audit) {}

    /**
     * What would move, largest first; only what there is.
     *
     * @return list<array{table: string, count: int}>
     */
    public function preview(Customer $from): array
    {
        $counts = [];
        foreach ($this->steps() as $step) {
            $counts += $step->counts($from->id);
        }
        $counts = array_filter($counts);
        arsort($counts);

        return array_map(fn (string $table, int $count) => ['table' => $table, 'count' => $count], array_keys($counts), array_values($counts));
    }

    /**
     * @throws BusinessRuleViolation CUSTOMER_MERGE_SAME, CUSTOMER_MERGED, CUSTOMER_ARCHIVED
     */
    public function __invoke(Customer $into, string $fromId): Customer
    {
        self::assertDifferent($into, $fromId);

        return DB::transaction(function () use ($into, $fromId) {
            $ids = [$into->id, $fromId];
            sort($ids);
            $steps = $this->steps();
            foreach ($steps as $step) {
                $step->lock($ids);
            }
            $customers = Customer::withTrashed()->whereKey($ids)->orderBy('id')->lockForUpdate()->get()->keyBy('id');
            /** @var Customer $into */
            $into = $customers[$into->id];
            /** @var Customer $from */
            $from = $customers[$fromId];
            foreach ([$from, $into] as $customer) {
                self::assertCanMerge($customer);
            }
            $counts = $this->preview($from);
            $wasFrom = self::snapshot($from);
            $wasInto = self::snapshot($into);

            // First the duplicate: this frees its phone number and lets the append-only rows move.
            $from->forceFill([
                'opening_balance' => '0', 'merged_into_id' => $into->id, 'merged_at' => now(), 'deleted_at' => now(),
            ])->save();
            // Earlier duplicates of the duplicate now point at the kept customer too.
            Customer::withTrashed()->where('merged_into_id', $from->id)->toBase()->update(['merged_into_id' => $into->id]);

            foreach (self::FILLED as $field) {
                if (blank($into->{$field})) {
                    $into->{$field} = $from->{$field};
                }
            }
            $into->notes = trim(implode("\n\n", array_filter([$into->notes, $from->notes], fn (?string $n) => filled($n)))) ?: null;
            $into->opening_balance = Decimal::add((string) $wasInto['opening_balance'], (string) $wasFrom['opening_balance'], 2);
            $into->save();

            foreach ($steps as $step) {
                $step->merge($from->id, $into->id);
            }

            [$old, $new] = Changes::between($wasInto, self::snapshot($into));
            $this->audit->record('customer.merged', $into, $old, $new + [
                'merged_customer' => ['id' => $from->id] + $wasFrom,
                'moved' => array_column($counts, 'count', 'table'),
            ]);
            $this->audit->record('customer.merged_away', $from, $wasFrom, ['merged_into_id' => $into->id, 'merged_into_code' => $into->code]);

            return $into;
        }, attempts: 3);
    }

    /** @throws BusinessRuleViolation */
    public static function assertDifferent(Customer $into, string $fromId): void
    {
        if ($into->id === $fromId) {
            throw new BusinessRuleViolation('CUSTOMER_MERGE_SAME', 'Choose two different customers to merge.');
        }
    }

    /** @throws BusinessRuleViolation */
    public static function assertCanMerge(Customer $customer): void
    {
        if ($customer->merged_into_id !== null) {
            throw new BusinessRuleViolation('CUSTOMER_MERGED', "{$customer->code} was already merged into another customer.", ['merged_into_id' => $customer->merged_into_id]);
        }
        if ($customer->trashed()) {
            throw new BusinessRuleViolation('CUSTOMER_ARCHIVED', "{$customer->code} is archived. Restore the customer before merging.");
        }
    }

    /** @return list<CustomerMergeStep> */
    private function steps(): array
    {
        return iterator_to_array($this->container->tagged(CustomerMergeStep::TAG), false);
    }

    /** @return array<string, mixed> */
    private static function snapshot(Customer $customer): array
    {
        return array_map(
            fn ($value) => $value instanceof \DateTimeInterface ? $value->format('Y-m-d') : $value,
            $customer->only(['code', 'name', 'opening_balance', 'notes', ...self::FILLED]),
        );
    }
}
