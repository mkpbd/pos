<?php

namespace App\Modules\Customers\Application\Services;

use App\Modules\Customers\Application\Contracts\CustomerMergeStep;
use Illuminate\Contracts\Foundation\Application;
use Illuminate\Support\Facades\DB;

/**
 * CU1c: the merge step of tables that only name the customer in `customer_id`: every row moves,
 * nothing else changes (not even `updated_at`).
 */
class MoveCustomerRows implements CustomerMergeStep
{
    /** @param list<string> $tables */
    public function __construct(private readonly array $tables) {}

    /** Called by the owning module's service provider. */
    public static function register(Application $app, string ...$tables): void
    {
        $id = 'customers.merge.'.implode('+', $tables);
        $app->bind($id, fn () => new self(array_values($tables)));
        $app->tag([$id], CustomerMergeStep::TAG);
    }

    public function tables(): array
    {
        return $this->tables;
    }

    public function counts(string $fromId): array
    {
        $counts = [];
        foreach ($this->tables as $table) {
            $counts[$table] = DB::table($table)->where('customer_id', $fromId)->count();
        }

        return $counts;
    }

    public function lock(array $customerIds): void {}

    public function merge(string $fromId, string $intoId): void
    {
        foreach ($this->tables as $table) {
            DB::table($table)->where('customer_id', $fromId)->update(['customer_id' => $intoId]);
        }
    }
}
