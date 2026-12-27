<?php

namespace App\Modules\Orders\Application\Contracts;

/**
 * LC1b: web orders in the live chat (organization from the tenant context).
 */
interface ChatOrders
{
    /**
     * The newest orders staff may send into a chat: those of the signed-in customer, or, for a
     * guest, those with the phone number they typed. `$branchIds` = the branches the member of
     * staff may see (null: all); `$orderId` = only this one.
     *
     * @param  list<string>|null  $branchIds
     * @return list<array{id: string, number: string, status: string, status_label: string, fulfilment: string, placed_at: string, total: string, currency: string, items: list<string>}>
     */
    public function pick(?string $customerId, ?string $phone, ?array $branchIds, ?string $orderId = null, int $limit = 10): array;

    /**
     * What a card shows of these orders, keyed by id; unknown ones are absent. `customer_id`: the
     * account the order was placed with (to decide who may see its number).
     *
     * @param  list<string>  $ids
     * @return array<string, array{number: string, status: string, status_label: string, fulfilment: string, placed_at: string, customer_id: ?string}>
     */
    public function cards(array $ids): array;
}
