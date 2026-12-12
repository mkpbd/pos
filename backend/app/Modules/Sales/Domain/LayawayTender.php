<?php

namespace App\Modules\Sales\Domain;

/**
 * LAY1: the deposits a layaway collected, paying (part of) the sale made when the customer
 * picks the goods up — a payment of method `layaway` naming the layaway. Created by the
 * server only (CompleteLayaway); the money itself entered the payments ledger with each deposit.
 */
final readonly class LayawayTender
{
    public function __construct(
        public string $amount,
        public string $layawayId,
        public string $layawayNumber,
    ) {}
}
