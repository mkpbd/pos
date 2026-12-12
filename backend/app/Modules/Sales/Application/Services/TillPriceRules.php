<?php

namespace App\Modules\Sales\Application\Services;

use App\Modules\Pos\Application\Contracts\TillApprovals;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\Gate;

/**
 * POS1a: who may charge what at the till, for one pricing of one cart (make a new one per
 * cart: it remembers the discount approval it checked).
 *
 * - Open-price products: the cashier types the price (`unit_price` required → PRICE_REQUIRED).
 * - Any other product is charged its list price unless `unit_price` differs from it: that
 *   needs `sales.price_override`, or a manager's till approval for that variant
 *   (`price_approval_id`), else APPROVAL_REQUIRED (`action: price_override`, `line`).
 * - ST2c, the list price: the store's branch price, else the selling price (`catalog`); for a
 *   wholesale customer the wholesale price when set (`wholesale`); then the highest quantity
 *   break the line reaches, when lower (`tier`). Only `catalog` lines take promotions.
 * - Manual item and invoice discounts need `sales.discount`, or a manager's till approval
 *   for discounts (`discount_approval_id`), else APPROVAL_REQUIRED (`action: discount`).
 *
 * Approvals are only checked here (APPROVAL_INVALID when unusable); checkout consumes them.
 * The Pos module provides them (TillApprovals), resolved only when a cart carries one.
 */
class TillPriceRules
{
    public const SOURCE_CATALOG = 'catalog';

    public const SOURCE_WHOLESALE = 'wholesale';

    public const SOURCE_TIER = 'tier';

    /** SC10: from one full pack on, the units cost the pack price ÷ units. */
    public const SOURCE_PACK = 'pack';

    public const SOURCE_OVERRIDE = 'override';

    public const SOURCE_OPEN = 'open';

    /** LAY1: the price locked when the layaway was made (the sale at pickup charges it as it was). */
    public const SOURCE_LAYAWAY = 'layaway';

    private readonly bool $canDiscount;

    private readonly bool $canOverride;

    private readonly string $requesterId;

    /** @var array{id: string, approver_id: string, approver_name: string}|null */
    private ?array $discountApproval = null;

    private bool $discountAuthorized = false;

    /**
     * @param  ?string  $storeId  the till's store: approvals given at another store do not count
     * @param  bool  $locked  LAY1: the cart repeats a layaway's locked prices and discounts (set by the
     *                        server only): every typed price and discount stands, no approval needed
     */
    public function __construct(TenantUser $actor, private readonly ?string $discountApprovalId, private readonly ?string $storeId = null, private readonly bool $locked = false)
    {
        $gate = Gate::forUser($actor);
        $this->canDiscount = $locked || $gate->allows('sales.discount');
        $this->canOverride = $locked || $gate->allows('sales.price_override');
        $this->requesterId = (string) $actor->getAuthIdentifier();
    }

    /**
     * The price a line is charged and where it comes from.
     *
     * @param  array<string, mixed>  $line  the cart line (`unit_price`, `price_approval_id`)
     * @param  array<string, mixed>  $variant  ProductDirectory variant
     * @param  string  $quantity  the line quantity (quantity breaks)
     * @param  ?string  $branchPrice  the variant's price at the store's branch, if set
     * @param  bool  $wholesale  the cart's customer buys at wholesale prices
     * @return array{unit_price: string, list_price: ?string, source: string, approval: ?array{id: string, approver_id: string, approver_name: string}}
     *
     * @throws BusinessRuleViolation PRICE_REQUIRED, APPROVAL_REQUIRED, APPROVAL_INVALID
     */
    public function linePrice(int $index, array $line, array $variant, string $quantity, ?string $branchPrice, bool $wholesale): array
    {
        $typed = isset($line['unit_price']) && $line['unit_price'] !== '' ? Decimal::round((string) $line['unit_price'], 2) : null;
        if ($typed !== null && Decimal::compare($typed, '0') <= 0) {
            throw new BusinessRuleViolation('PRICE_REQUIRED', 'Enter a price greater than zero.', ['line' => $index]);
        }

        if ($variant['open_price'] ?? false) {
            if ($typed === null) {
                throw new BusinessRuleViolation('PRICE_REQUIRED', "Enter the price of {$variant['product_name']}.", ['line' => $index]);
            }

            return ['unit_price' => $typed, 'list_price' => null, 'source' => self::SOURCE_OPEN, 'approval' => null];
        }

        [$list, $source] = self::listPrice($variant, $quantity, $branchPrice, $wholesale);
        if ($this->locked && $typed !== null) {
            return ['unit_price' => $typed, 'list_price' => $list, 'source' => self::SOURCE_LAYAWAY, 'approval' => null];
        }
        if ($typed === null || Decimal::compare($typed, $list) === 0) {
            return ['unit_price' => $list, 'list_price' => $list, 'source' => $source, 'approval' => null];
        }

        $approval = null;
        if (! $this->canOverride) {
            $approvalId = $line['price_approval_id'] ?? null;
            if (blank($approvalId)) {
                throw new BusinessRuleViolation('APPROVAL_REQUIRED', "A manager must approve the new price of {$variant['product_name']}.", [
                    'action' => 'price_override',
                    'line' => $index,
                ]);
            }
            $approval = $this->approvals()->check((string) $approvalId, $this->requesterId, TillApprovals::PRICE_OVERRIDE, $this->scoped(['variant_id' => $variant['variant_id']]));
        }

        return ['unit_price' => $typed, 'list_price' => $list, 'source' => self::SOURCE_OVERRIDE, 'approval' => $approval];
    }

    /**
     * ST2c: the list price of a non-open-price line and its source.
     *
     * @param  array<string, mixed>  $variant  with `wholesale_price` and `price_tiers` ({min_quantity, price}, by min_quantity)
     * @return array{0: string, 1: string}
     */
    private static function listPrice(array $variant, string $quantity, ?string $branchPrice, bool $wholesale): array
    {
        $price = Decimal::round($branchPrice ?? (string) $variant['selling_price'], 2);
        $source = self::SOURCE_CATALOG;
        if ($wholesale && ($variant['wholesale_price'] ?? null) !== null) {
            [$price, $source] = [Decimal::round((string) $variant['wholesale_price'], 2), self::SOURCE_WHOLESALE];
        }

        $reached = null;
        $reachedMin = '0';
        foreach ($variant['price_tiers'] ?? [] as $tier) {
            $min = (string) $tier['min_quantity'];
            if (Decimal::compare($quantity, $min) >= 0 && Decimal::compare($min, $reachedMin) > 0) {
                [$reached, $reachedMin] = [Decimal::round((string) $tier['price'], 2), $min];
            }
        }
        if ($reached !== null && Decimal::compare($reached, $price) < 0) {
            [$price, $source] = [$reached, self::SOURCE_TIER];
        }

        // SC10: a priced pack works like a quantity break at its units (the biggest pack reached wins).
        $pack = null;
        $packUnits = '0';
        foreach ($variant['packs'] ?? [] as $candidate) {
            if (($candidate['price'] ?? null) === null) {
                continue;
            }
            $units = (string) $candidate['units'];
            if (Decimal::compare($quantity, $units) >= 0 && Decimal::compare($units, $packUnits) > 0) {
                [$pack, $packUnits] = [Decimal::round(Decimal::div((string) $candidate['price'], $units, 6), 2), $units];
            }
        }
        if ($pack !== null && Decimal::compare($pack, $price) < 0) {
            [$price, $source] = [$pack, self::SOURCE_PACK];
        }

        return [$price, $source];
    }

    /**
     * Allows a manual discount (call only when one is given): with `sales.discount`, else
     * with the cart's discount approval (checked once per cart).
     *
     * @param  array<string, mixed>  $where  `line` index, or `field: invoice_discount`
     *
     * @throws BusinessRuleViolation APPROVAL_REQUIRED, APPROVAL_INVALID
     */
    public function authorizeDiscount(array $where): void
    {
        if ($this->canDiscount || $this->discountAuthorized) {
            return;
        }
        if (blank($this->discountApprovalId)) {
            throw new BusinessRuleViolation('APPROVAL_REQUIRED', 'A manager must approve this discount.', ['action' => 'discount'] + $where);
        }

        $this->discountApproval = $this->approvals()->check((string) $this->discountApprovalId, $this->requesterId, TillApprovals::DISCOUNT, $this->scoped([]));
        $this->discountAuthorized = true;
    }

    /**
     * The discount approval the cart's manual discounts used (null when none was needed).
     *
     * @return array{id: string, approver_id: string, approver_name: string}|null
     */
    public function discountApproval(): ?array
    {
        return $this->discountApproval;
    }

    /**
     * @param  array<string, mixed>  $details
     * @return array<string, mixed>
     */
    private function scoped(array $details): array
    {
        return $this->storeId === null ? $details : $details + ['store_id' => $this->storeId];
    }

    private function approvals(): TillApprovals
    {
        return app(TillApprovals::class);
    }
}
