<?php

namespace App\Modules\Loyalty\Application\Services;

use App\Modules\Loyalty\Infrastructure\Models\LoyaltyAccount;
use App\Modules\Loyalty\Infrastructure\Models\LoyaltySettings;
use App\Modules\Loyalty\Infrastructure\Models\LoyaltyTier;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * LOY2: tiers and what a customer's account looks like — tier, the next tier, points about to
 * expire — for the customer page, the receipt and the storefront account. Runs in the tenant's
 * scope.
 */
class LoyaltyProfile
{
    /** Points that expire within this many days are "expiring soon". */
    public const SOON_DAYS = 30;

    public function __construct(private readonly PointsExpiry $expiry) {}

    /**
     * The organization's tiers, lowest first.
     *
     * @return Collection<int, LoyaltyTier>
     */
    public function tiers(): Collection
    {
        return LoyaltyTier::query()->orderBy('min_points')->get();
    }

    /**
     * The highest tier reached with $lifetimeEarned points, or null.
     *
     * @param  Collection<int, LoyaltyTier>|null  $tiers
     */
    public function tierFor(int $lifetimeEarned, ?Collection $tiers = null): ?LoyaltyTier
    {
        return ($tiers ?? $this->tiers())->filter(fn (LoyaltyTier $t) => $t->min_points <= $lifetimeEarned)->last();
    }

    /**
     * $points with the tier's bonus added (rounded down): 12 points at +50 % → 18.
     */
    public function withBonus(int $points, int $lifetimeEarned): int
    {
        $tier = $this->tierFor($lifetimeEarned);
        if ($tier === null || $tier->bonus_percent === 0 || $points <= 0) {
            return $points;
        }

        return $points + intdiv($points * $tier->bonus_percent, 100);
    }

    /**
     * Balance, tier, next tier and expiring points of a customer; null without a program.
     *
     * @return array{balance: int, lifetime_earned: int, point_value: string, tier: ?array{name: string, bonus_percent: int}, next_tier: ?array{name: string, points_needed: int}, expiring: ?array{points: int, by: string}, expiry_months: ?int}|null
     */
    public function summary(string $customerId, ?LoyaltySettings $settings = null): ?array
    {
        $settings ??= LoyaltySettings::query()->first();
        if ($settings === null || ! $settings->is_enabled) {
            return null;
        }
        $account = LoyaltyAccount::query()->where('customer_id', $customerId)->first();
        $earned = (int) ($account->lifetime_earned ?? 0);
        $tiers = $this->tiers();
        $tier = $this->tierFor($earned, $tiers);
        $next = $tiers->first(fn (LoyaltyTier $t) => $t->min_points > $earned);

        return [
            'balance' => (int) ($account->balance ?? 0),
            'lifetime_earned' => $earned,
            'point_value' => (string) $settings->point_value,
            'tier' => $tier === null ? null : ['name' => $tier->name, 'bonus_percent' => $tier->bonus_percent],
            'next_tier' => $next === null ? null : ['name' => $next->name, 'points_needed' => $next->min_points - $earned],
            'expiring' => $this->expiring($customerId, $settings),
            'expiry_months' => $settings->expiry_months,
        ];
    }

    /**
     * Points that expire within SOON_DAYS, and the day the last of them go.
     *
     * @return array{points: int, by: string}|null
     */
    public function expiring(string $customerId, LoyaltySettings $settings): ?array
    {
        if ($settings->expiry_months === null) {
            return null;
        }
        $now = CarbonImmutable::now();
        $points = $this->expiry->expirable($customerId, PointsExpiry::cutoff($now, $settings->expiry_months)->addDays(self::SOON_DAYS));

        return $points > 0 ? ['points' => $points, 'by' => $now->addDays(self::SOON_DAYS)->toDateString()] : null;
    }
}
