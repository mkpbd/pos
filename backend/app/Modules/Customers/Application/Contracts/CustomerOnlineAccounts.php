<?php

namespace App\Modules\Customers\Application\Contracts;

use Illuminate\Database\Query\Builder;

/**
 * The customer's online store account, as the customer screens show it (the e-mail is null for
 * accounts created with a mobile number, BD1a). Implemented by
 * the CustomerAccounts module; without it every customer has none.
 */
interface CustomerOnlineAccounts
{
    /**
     * @return array{email: ?string, email_verified_at: ?string, phone: ?string, phone_verified_at: ?string, last_login_at: ?string, status: string, created_at: ?string}|null
     */
    public function forCustomer(string $customerId): ?array;

    /**
     * BD1b: the id of the customer's online account, or null (an order staff enter for the
     * customer shows in that account).
     */
    public function accountId(string $customerId): ?string;

    /**
     * CU1c: `customer_id`, `phone` and `email` of every account (not yet limited to an
     * organization), to find duplicate customers; null without online accounts.
     */
    public function contacts(): ?Builder;
}
