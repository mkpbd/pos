<?php

namespace App\Modules\Loyalty\Application\Services;

use App\Modules\Loyalty\Domain\PointsRule;
use App\Modules\Loyalty\Infrastructure\Models\LoyaltyAccount;
use App\Modules\Loyalty\Infrastructure\Models\LoyaltySettings;
use App\Modules\Loyalty\Infrastructure\Models\LoyaltyTransaction;
use App\Modules\Orders\Application\Contracts\OrderLoyalty;
use App\Modules\Shared\Domain\ValueObjects\Decimal;

/**
 * LOY2: points on web orders. Earned once the order is delivered and paid (the same rule and
 * tier bonus as a till sale, on the goods), taken back pro rata when returns are refunded.
 */
class EloquentOrderLoyalty implements OrderLoyalty
{
    public function __construct(private readonly PointsLedger $ledger, private readonly LoyaltyProfile $profile) {}

    public function award(string $customerId, string $basis, string $orderId, string $orderNumber): void
    {
        $settings = LoyaltySettings::query()->first();
        if ($settings === null || ! $settings->is_enabled) {
            return;
        }
        if (LoyaltyTransaction::query()->where('order_id', $orderId)->where('type', 'earn')->exists()) {
            return;
        }
        $earned = (int) (LoyaltyAccount::query()->where('customer_id', $customerId)->value('lifetime_earned') ?? 0);
        $points = $this->profile->withBonus(PointsRule::earned($basis, $settings->spend_amount, $settings->points_per_spend), $earned);
        if ($points > 0) {
            $this->ledger->post($customerId, $points, ['type' => 'earn', 'source_type' => 'web_order', 'source_id' => $orderId, 'source_number' => $orderNumber, 'order_id' => $orderId]);
        }
    }

    public function reverse(string $customerId, string $orderId, string $returnId, string $returnNumber, string $returnedShare): void
    {
        $sums = LoyaltyTransaction::query()->where('order_id', $orderId)->groupBy('type')->selectRaw('type, SUM(points) as points')->pluck('points', 'type');
        $earned = (int) ($sums['earn'] ?? 0);
        $reversed = (int) ($sums['earn_reversal'] ?? 0); // negative
        $share = Decimal::compare($returnedShare, '1') > 0 ? '1' : $returnedShare;
        $due = PointsRule::share($earned, $share) + $reversed;
        if ($due > 0) {
            $this->ledger->post($customerId, -$due, ['type' => 'earn_reversal', 'source_type' => 'web_order_return', 'source_id' => $returnId, 'source_number' => $returnNumber, 'order_id' => $orderId]);
        }
    }
}
