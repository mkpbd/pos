<?php

namespace App\Modules\Customers\Application\Contracts;

use App\Modules\Customers\Infrastructure\Models\Customer;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;

/**
 * CU1b: one module's events on a customer's timeline — shop sales, payments, web orders,
 * points, store credit, text messages, staff notes. Customers depends on no module for them:
 * each owner tags its implementation with TAG in its service provider, and a module that is
 * not there simply adds nothing.
 */
interface CustomerTimelineSource
{
    public const TAG = 'customers.timeline';

    /**
     * Any one of these lets a user see this source's events; [] = everyone who may view the
     * customer.
     *
     * @return list<string>
     */
    public function permissions(): array;

    /**
     * The customer's events at or before `$before` (null = all), newest first, at most `$limit`.
     *
     * Each event: `type` (sale, sale_return, payment, web_order, web_return, loyalty,
     * store_credit, sms, note, joined, merged), `at`, and as it fits: `id`, `number`, `amount` and
     * `currency` (a NUMERIC string; the type says which way the money went, store credit is
     * signed: + put in, − taken out), `due`, `status`, `status_label`, `kind` (the entry's own
     * type: birthday, top_up, cash...), `points` (signed), `text`,
     * `actor_id` (the staff user), `pinned`.
     *
     * @param  list<string>|null  $branchIds  the viewer's branches (null = every branch), for
     *                                        sources whose documents belong to a branch
     * @return list<array<string, mixed>&array{type: string, at: CarbonInterface}>
     */
    public function events(Customer $customer, ?CarbonImmutable $before, int $limit, ?array $branchIds): array;
}
