<?php

namespace App\Modules\Orders\Application\Actions;

use App\Modules\Orders\Infrastructure\Models\OrderReturn;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Closure;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Validation\ValidationException;

/**
 * WR1: approve or mark received many web returns from the list. Each return on its own (own
 * transaction, lock, history, audit and e-mail, exactly as on its page), so one that cannot
 * move never blocks the others; the result lists every return. Approve keeps the quantities
 * asked for and gives back no delivery fee; receive puts every line back in stock. A refund is
 * never done in bulk: its method (and cash drawer) is chosen per return.
 */
class ChangeReturnsInBulk
{
    public function __construct(private readonly OrderReturnWorkflow $workflow) {}

    /**
     * @param  list<string>  $returnIds
     * @param  list<string>|null  $branchIds  the caller's branches (null = all); other returns count as unknown
     * @return list<array{id: string, number: ?string, ok: bool, error_code?: string, message?: string}>
     */
    public function approve(array $returnIds, ?string $note, string $actorId, ?array $branchIds = null): array
    {
        return $this->each($returnIds, $branchIds, fn (OrderReturn $r) => $this->workflow->approve($r, null, null, $note, $actorId));
    }

    /**
     * @param  list<string>  $returnIds
     * @param  list<string>|null  $branchIds
     * @return list<array{id: string, number: ?string, ok: bool, error_code?: string, message?: string}>
     */
    public function receive(array $returnIds, string $actorId, ?array $branchIds = null): array
    {
        return $this->each($returnIds, $branchIds, fn (OrderReturn $r) => $this->workflow->receive($r, [], $actorId));
    }

    /**
     * @param  list<string>  $returnIds
     * @param  list<string>|null  $branchIds
     * @param  Closure(OrderReturn): mixed  $change
     * @return list<array{id: string, number: ?string, ok: bool, error_code?: string, message?: string}>
     */
    private function each(array $returnIds, ?array $branchIds, Closure $change): array
    {
        $ids = array_values(array_unique($returnIds));
        $returns = OrderReturn::query()
            ->when($branchIds !== null, fn (Builder $q) => $q->whereHas('order', fn (Builder $o) => $o->whereIn('branch_id', $branchIds)))
            ->whereIn('id', $ids)->get()->keyBy('id');
        $results = [];

        foreach ($ids as $id) {
            /** @var OrderReturn|null $return */
            $return = $returns->get($id);
            if ($return === null) {
                $results[] = ['id' => $id, 'number' => null, 'ok' => false, 'error_code' => 'NOT_FOUND', 'message' => 'Return not found.'];

                continue;
            }
            try {
                $change($return);
                $results[] = ['id' => $id, 'number' => $return->number, 'ok' => true];
            } catch (BusinessRuleViolation $e) {
                $results[] = ['id' => $id, 'number' => $return->number, 'ok' => false, 'error_code' => $e->errorCode, 'message' => $e->getMessage()];
            } catch (ValidationException $e) {
                $results[] = ['id' => $id, 'number' => $return->number, 'ok' => false, 'error_code' => 'VALIDATION_FAILED', 'message' => $e->getMessage()];
            }
        }

        return $results;
    }
}
