<?php

namespace App\Modules\Orders\Domain;

use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;

/**
 * Web order lifecycle (ADR-003):
 *
 *   pending_payment      → confirmed | cancelled
 *   pending_confirmation → confirmed | cancelled   (BD1b: a COD order held for a confirmation call)
 *   confirmed       → processing | cancelled
 *   processing      → shipped | cancelled
 *   shipped         → delivered
 *   confirmed | processing → pending_confirmation  (WO1: back to pending, see canGoBackToPending())
 *
 * `failed` is reserved for online gateways (E8c); `delivered` and `cancelled` are final.
 */
enum OrderStatus: string
{
    case PendingPayment = 'pending_payment';
    case PendingConfirmation = 'pending_confirmation';
    case Confirmed = 'confirmed';
    case Processing = 'processing';
    case Shipped = 'shipped';
    case Delivered = 'delivered';
    case Cancelled = 'cancelled';
    case Failed = 'failed';

    public function label(): string
    {
        return match ($this) {
            self::PendingPayment => 'Awaiting payment',
            self::PendingConfirmation => 'Awaiting confirmation',
            self::Confirmed => 'Confirmed',
            self::Processing => 'Processing',
            self::Shipped => 'Shipped',
            self::Delivered => 'Delivered',
            self::Cancelled => 'Cancelled',
            self::Failed => 'Failed',
        };
    }

    /**
     * @return list<self>
     */
    public function next(): array
    {
        return match ($this) {
            self::PendingPayment, self::PendingConfirmation => [self::Confirmed, self::Cancelled],
            self::Confirmed => [self::Processing, self::Cancelled],
            self::Processing => [self::Shipped, self::Cancelled],
            self::Shipped => [self::Delivered],
            self::Delivered, self::Cancelled, self::Failed => [],
        };
    }

    /**
     * WO1: an order not shipped yet can be put back to awaiting confirmation (the customer asked
     * to wait). Not one of next(): it is a step back, done only on purpose (OrderWorkflow::backToPending).
     */
    public function canGoBackToPending(): bool
    {
        return $this === self::Confirmed || $this === self::Processing;
    }

    public function canBecome(self $to): bool
    {
        return in_array($to, $this->next(), true);
    }

    /**
     * @throws BusinessRuleViolation INVALID_STATUS_TRANSITION
     */
    public function assertCanBecome(self $to, string $number): void
    {
        if (! $this->canBecome($to)) {
            throw new BusinessRuleViolation(
                'INVALID_STATUS_TRANSITION',
                "{$number} is {$this->label()}; it cannot become {$to->label()}.",
                ['from' => $this->value, 'to' => $to->value, 'allowed' => array_map(fn (self $s) => $s->value, $this->next())],
            );
        }
    }
}
