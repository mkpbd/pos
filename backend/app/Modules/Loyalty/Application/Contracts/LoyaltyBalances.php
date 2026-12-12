<?php

namespace App\Modules\Loyalty\Application\Contracts;

/**
 * Read access to the loyalty program and customers' point balances for other modules
 * (Phase 8: the AI customer insights' loyalty suggestions).
 */
interface LoyaltyBalances
{
    /**
     * @return array{enabled: bool, point_value: string}
     */
    public function program(string $organizationId): array;

    /**
     * Current point balances; customers without an account are left out (0 points).
     *
     * @param  list<string>  $customerIds
     * @return array<string, int>
     */
    public function balances(string $organizationId, array $customerIds): array;

    /**
     * LOY2: a customer's account for the storefront — balance, point value, tier, next tier,
     * expiring points. Null while the program is off.
     *
     * @return array{balance: int, lifetime_earned: int, point_value: string, tier: ?array{name: string, bonus_percent: int}, next_tier: ?array{name: string, points_needed: int}, expiring: ?array{points: int, by: string}, expiry_months: ?int}|null
     */
    public function summary(string $organizationId, string $customerId): ?array;
}
