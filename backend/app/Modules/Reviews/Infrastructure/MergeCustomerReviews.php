<?php

namespace App\Modules\Reviews\Infrastructure;

use App\Modules\Customers\Application\Contracts\CustomerMergeStep;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * CU1c: reviews of a merged customer. One customer reviews a product once, so a second review of
 * the same product stays with the archived duplicate (it is still shown and counted).
 */
class MergeCustomerReviews implements CustomerMergeStep
{
    public function tables(): array
    {
        return ['reviews'];
    }

    public function counts(string $fromId): array
    {
        return ['reviews' => DB::table('reviews')->where('customer_id', $fromId)->count()];
    }

    public function lock(array $customerIds): void {}

    public function merge(string $fromId, string $intoId): void
    {
        DB::table('reviews')->where('customer_id', $fromId)
            ->whereNotIn('product_id', fn (Builder $q) => $q->from('reviews')->where('customer_id', $intoId)->select('product_id'))
            ->update(['customer_id' => $intoId]);
    }
}
