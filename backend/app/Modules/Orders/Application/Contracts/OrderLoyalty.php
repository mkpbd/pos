<?php

namespace App\Modules\Orders\Application\Contracts;

/**
 * LOY2: what Orders needs from a loyalty program for web orders. Declared here and implemented
 * by the Loyalty module (which depends on Orders, not the other way round); without it nothing
 * is earned. Every method runs inside the caller's order transaction.
 */
interface OrderLoyalty
{
    /**
     * The order was delivered and paid: earns points on $basis (the goods: total less delivery
     * and the COD fee). Safe to call twice for one order.
     */
    public function award(string $customerId, string $basis, string $orderId, string $orderNumber): void;

    /**
     * A return against the order was refunded. $returnedShare is the part of the goods refunded
     * so far (all refunded returns, 0–1): that share of the earned points is taken back.
     */
    public function reverse(string $customerId, string $orderId, string $returnId, string $returnNumber, string $returnedShare): void;
}
