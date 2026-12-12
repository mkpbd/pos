<?php

namespace App\Modules\Sales\Application\Contracts;

use DateTimeInterface;

/**
 * HR3c: what each staff member sold at the till in a period, for sales commission (computed by
 * the Hr module). A sale counts for its salesperson (`sold_by_user_id`), else for the cashier who
 * rang it up; its value is the total net of tax (`total - tax_total`, so after discounts), and
 * completed returns in the period are taken off the seller of the returned sale, whenever it
 * was sold. Cancelled sales do not count.
 */
interface StaffSales
{
    /**
     * @param  list<string>  $userIds
     * @param  DateTimeInterface  $from  inclusive
     * @param  DateTimeInterface  $to  exclusive
     * @return array<string, array{sales: string, sale_count: int, returns: string}> by user id; users without sales or returns are left out
     */
    public function netByUser(string $organizationId, array $userIds, DateTimeInterface $from, DateTimeInterface $to): array;
}
