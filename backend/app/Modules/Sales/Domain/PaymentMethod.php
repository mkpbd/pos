<?php

namespace App\Modules\Sales\Domain;

/**
 * Ways to pay at the till. Loyalty points are redeemed at the value set by the loyalty
 * program (only for a customer with enough points). POS1b: store credit (the sale's customer's
 * balance) and gift cards / vouchers / credit notes are stored value held in the StoredValue
 * module — like points, they are not money and never go through the payments ledger.
 * POS1c: `exchange` is the value of goods returned at the till paying for the new sale (a
 * payment of the new sale and a refund of its return); it is set by the server only.
 * LAY1: `layaway` is the deposits a layaway collected earlier (money already in the ledger)
 * paying the sale made when it is picked up; set by the server only (CompleteLayaway).
 */
enum PaymentMethod: string
{
    case Cash = 'cash';
    case Card = 'card';
    case MobileBanking = 'mobile_banking';
    /** TM1: paid straight into the bank (the reference is the transfer id) or by cheque (its number). */
    case BankTransfer = 'bank_transfer';
    case Cheque = 'cheque';
    case LoyaltyPoints = 'loyalty_points';
    case StoreCredit = 'store_credit';
    case GiftCard = 'gift_card';
    case Exchange = 'exchange';
    case Layaway = 'layaway';

    public function label(): string
    {
        return match ($this) {
            self::Cash => 'Cash',
            self::Card => 'Card',
            self::MobileBanking => 'Mobile banking',
            self::BankTransfer => 'Bank transfer',
            self::Cheque => 'Cheque',
            self::LoyaltyPoints => 'Loyalty points',
            self::StoreCredit => 'Store credit',
            self::GiftCard => 'Gift card',
            self::Exchange => 'Exchange',
            self::Layaway => 'Layaway deposit',
        };
    }

    /**
     * Value held with the business rather than money (StoredValue module, loyalty).
     */
    public function isStoredValue(): bool
    {
        return in_array($this, [self::LoyaltyPoints, self::StoreCredit, self::GiftCard], true);
    }

    /**
     * Money that goes through the payments ledger (cash through the drawer). Stored value and
     * (POS1c) exchanges are value, not money, and are kept out of it.
     */
    public function isLedgerMoney(): bool
    {
        return in_array($this, [self::Cash, self::Card, self::MobileBanking, self::BankTransfer, self::Cheque], true);
    }

    /** POS1c / LAY1: set by the server only, never accepted from a client. */
    public function isInternal(): bool
    {
        return in_array($this, [self::Exchange, self::Layaway], true);
    }

    /** TM1: a tender that is nothing without its reference (transfer id, cheque number). */
    public function requiresReference(): bool
    {
        return in_array($this, [self::BankTransfer, self::Cheque], true);
    }

    /**
     * Methods a client may tender at checkout or refund a return with (`exchange` and `layaway` are internal).
     *
     * @return list<self>
     */
    public static function tenderable(): array
    {
        return array_values(array_filter(self::cases(), fn (self $m) => ! $m->isInternal()));
    }
}
