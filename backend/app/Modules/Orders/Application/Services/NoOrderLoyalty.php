<?php

namespace App\Modules\Orders\Application\Services;

use App\Modules\Orders\Application\Contracts\OrderLoyalty;

/**
 * LOY2: default when no loyalty module is installed — web orders earn nothing.
 */
class NoOrderLoyalty implements OrderLoyalty
{
    public function award(string $customerId, string $basis, string $orderId, string $orderNumber): void {}

    public function reverse(string $customerId, string $orderId, string $returnId, string $returnNumber, string $returnedShare): void {}
}
