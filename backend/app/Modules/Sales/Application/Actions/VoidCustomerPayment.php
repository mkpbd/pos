<?php

namespace App\Modules\Sales\Application\Actions;

use App\Modules\Accounting\Application\Contracts\JournalPoster;
use App\Modules\Payments\Application\Contracts\PaymentLedger;
use App\Modules\Payments\Domain\LedgerEntry;
use App\Modules\Payments\Domain\PaymentDirection;
use App\Modules\Payments\Domain\PaymentMethod;
use App\Modules\Payments\Domain\PaymentSource;
use App\Modules\Sales\Application\Services\CustomerCredit;
use App\Modules\Sales\Infrastructure\Models\CustomerPayment;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\MobileWallet;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * CT2: cancels a customer payment recorded by mistake, the way VoidSupplierMoney does: the row
 * stays (marked void), the customer owes the amount again, and the opposite ledger entry is
 * booked in the payment's branch. Cash comes out of the voiding user's drawer
 * (CASH_SESSION_REQUIRED, INSUFFICIENT_CASH).
 */
class VoidCustomerPayment
{
    public function __construct(
        private readonly CustomerCredit $credit,
        private readonly PaymentLedger $payments,
        private readonly AuditTrail $audit,
        private readonly JournalPoster $journals,
    ) {}

    public function __invoke(TenantUser $actor, CustomerPayment $payment, string $reason): CustomerPayment
    {
        if (! $actor->canAccessBranch($payment->branch_id)) {
            throw new NotFoundHttpException;
        }

        return DB::transaction(function () use ($actor, $payment, $reason) {
            // The customer first, like every other change of what they owe (same lock order).
            $this->credit->lock($payment->customer_id);
            /** @var CustomerPayment $locked */
            $locked = CustomerPayment::query()->whereKey($payment->id)->lockForUpdate()->firstOrFail();
            if ($locked->customer_id !== $payment->customer_id) { // merged into another customer meanwhile
                $this->credit->lock($locked->customer_id);
            }
            if ($locked->voided_at !== null) {
                throw new BusinessRuleViolation('ALREADY_VOIDED', "{$locked->number} is already void.");
            }

            $this->payments->record($actor, $locked->branch_id, [
                new LedgerEntry(PaymentDirection::Out, PaymentMethod::from($locked->method), $locked->amount, $locked->customer_id, $locked->reference, "Void: {$reason}", wallet: MobileWallet::tryFrom((string) $locked->wallet)),
            ], new PaymentSource(PaymentSource::CUSTOMER_PAYMENT_VOID, $locked->id, $locked->number));

            $locked->update(['voided_at' => now(), 'voided_by' => $actor->getAuthIdentifier(), 'void_reason' => $reason]);
            $this->audit->record('customer_payment.voided', $locked, old: ['voided_at' => null], new: [
                'number' => $locked->number,
                'amount' => $locked->amount,
                'method' => $locked->method,
                'reason' => $reason,
            ]);
            $this->journals->queue(PaymentSource::CUSTOMER_PAYMENT_VOID, $locked->id);

            return $locked;
        });
    }
}
