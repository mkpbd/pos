<?php

namespace App\Modules\Layaways\Application\Actions;

use App\Modules\Layaways\Application\Services\LayawayMoney;
use App\Modules\Layaways\Application\Services\LayawayStock;
use App\Modules\Layaways\Domain\LayawayStatus;
use App\Modules\Layaways\Infrastructure\Models\Layaway;
use App\Modules\Layaways\Infrastructure\Models\LayawaySettings;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Money;
use Illuminate\Support\Facades\DB;

/**
 * LAY1: cancels an open layaway — the goods go back on the shelf, the deposits are paid back
 * less the forfeit (the program's percentage unless the manager sets another amount, never
 * more than the deposits); the refunds given must add up to exactly what is paid back.
 */
class CancelLayaway
{
    public function __construct(
        private readonly LayawayStock $stock,
        private readonly LayawayMoney $money,
    ) {}

    /**
     * @param  array{reason: string, forfeit_amount?: ?string, refunds?: list<array{method: string, amount: string, reference?: ?string, wallet?: ?string}>}  $data
     *
     * @throws BusinessRuleViolation LAYAWAY_NOT_OPEN, REFUND_MISMATCH, CASH_SESSION_REQUIRED, INSUFFICIENT_CASH
     */
    public function __invoke(TenantUser $actor, Layaway $layaway, array $data): Layaway
    {
        return DB::transaction(function () use ($actor, $layaway, $data) {
            /** @var Layaway $locked */
            $locked = Layaway::query()->whereKey($layaway->id)->lockForUpdate()->firstOrFail();
            if ($locked->status !== LayawayStatus::Open) {
                throw new BusinessRuleViolation('LAYAWAY_NOT_OPEN', "{$locked->number} is already {$locked->status->value}.");
            }
            $currency = $locked->currency;
            $deposits = Money::of($locked->deposit_total, $currency);
            $forfeit = isset($data['forfeit_amount']) && $data['forfeit_amount'] !== null && $data['forfeit_amount'] !== ''
                ? Money::of((string) $data['forfeit_amount'], $currency)
                : $deposits->percent(LayawaySettings::forOrganization($locked->organization_id)->forfeit_percent);
            if ($forfeit->greaterThan($deposits)) {
                $forfeit = $deposits;
            }
            $refundDue = $deposits->minus($forfeit);
            $refunds = array_values($data['refunds'] ?? []);
            if (! LayawayMoney::sum($refunds, $currency)->equals($refundDue)) {
                throw new BusinessRuleViolation('REFUND_MISMATCH', "The refunds must add up to {$refundDue->amount()} (deposits {$deposits->amount()} less the forfeit {$forfeit->amount()}).", ['refund_due' => $refundDue->amount(), 'forfeit' => $forfeit->amount()]);
            }

            $this->stock->release($locked, 'layaway_cancellation');
            $locked->refund_total = $this->money->refund($actor, $locked, $refunds);
            $this->money->forfeit($actor, $locked, $forfeit->amount());
            $locked->forceFill([
                'status' => LayawayStatus::Cancelled,
                'forfeit_total' => $forfeit->amount(),
                'cancelled_at' => now(),
                'cancelled_by' => $actor->getAuthIdentifier(),
                'cancellation_reason' => trim($data['reason']),
            ])->save();

            return $locked;
        });
    }
}
