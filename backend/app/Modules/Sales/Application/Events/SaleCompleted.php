<?php

namespace App\Modules\Sales\Application\Events;

use Illuminate\Contracts\Events\ShouldDispatchAfterCommit;

/**
 * WH1: a till sale was completed (CompleteSale: plain sales, exchanges, layaway pickups).
 * Dispatched after the sale's transaction commits — a rolled-back checkout announces nothing.
 */
final readonly class SaleCompleted implements ShouldDispatchAfterCommit
{
    public function __construct(
        public string $organizationId,
        public string $saleId,
        public string $branchId,
    ) {}
}
