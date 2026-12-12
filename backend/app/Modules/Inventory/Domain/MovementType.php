<?php

namespace App\Modules\Inventory\Domain;

enum MovementType: string
{
    case Opening = 'opening';
    case AdjustmentIn = 'adjustment_in';
    case AdjustmentOut = 'adjustment_out';
    case TransferOut = 'transfer_out';
    case TransferIn = 'transfer_in';
    case PurchaseReceipt = 'purchase_receipt';
    case PurchaseReturn = 'purchase_return';
    case Sale = 'sale';
    case SaleCancellation = 'sale_cancellation';
    case SaleReturn = 'sale_return';
    case OnlineOrder = 'online_order';
    case OnlineOrderCancel = 'online_order_cancel';
    /** Goods of a delivered web order coming back on an online return (E10b). */
    case OnlineReturn = 'online_return';
    /**
     * SC3: a value-only cost adjustment (landed cost posted after the receipt). Quantity 0;
     * the stock value of the level grows by the movement's `value`, so its average cost rises.
     */
    case LandedCost = 'landed_cost';
    /** SC9: components leaving for a kit assembly, or a kit leaving when it is broken down. */
    case AssemblyOut = 'assembly_out';
    /** SC9: kits made by an assembly, or components put back when a kit is broken down. */
    case AssemblyIn = 'assembly_in';
    /** LAY1: goods set aside for a layaway (they leave the shelf until it is picked up or cancelled). */
    case Layaway = 'layaway';
    /** LAY1: set-aside goods coming back (to the batches they left): the layaway was cancelled, or is sold at pickup. */
    case LayawayRelease = 'layaway_release';

    public function isValueOnly(): bool
    {
        return $this === self::LandedCost;
    }

    /**
     * Inbound movements bring their own unit cost and update the weighted average;
     * outbound movements leave at the current average cost.
     */
    public function isInbound(): bool
    {
        return in_array($this, [self::Opening, self::AdjustmentIn, self::TransferIn, self::PurchaseReceipt, self::SaleCancellation, self::SaleReturn, self::OnlineOrderCancel, self::OnlineReturn, self::AssemblyIn, self::LayawayRelease], true);
    }

    /**
     * Web orders never oversell (ADR-004), kits are never built from (or broken out of)
     * stock that is not there (SC9), and a layaway only sets aside goods that are there (LAY1):
     * the branch's allow_negative_stock does not apply.
     */
    public function forbidsNegativeStock(): bool
    {
        return $this === self::OnlineOrder || $this === self::AssemblyOut || $this === self::Layaway;
    }
}
