<?php

namespace App\Modules\Layaways\Application\Services;

use App\Modules\Accounting\Application\Contracts\JournalPoster;
use App\Modules\Layaways\Infrastructure\Models\Layaway;
use App\Modules\Layaways\Infrastructure\Models\LayawayPayment;
use App\Modules\Payments\Application\Contracts\PaymentLedger;
use App\Modules\Payments\Domain\LedgerEntry;
use App\Modules\Payments\Domain\PaymentDirection;
use App\Modules\Payments\Domain\PaymentMethod as LedgerMethod;
use App\Modules\Payments\Domain\PaymentSource;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\MobileWallet;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Domain\ValueObjects\Money;
use Illuminate\Support\Str;

/**
 * LAY1: the money of a layaway — deposits in and refunds out — written as append-only rows,
 * into the payments ledger (cash through the cashier's open drawer) and to accounting, inside
 * the caller's transaction with the layaway locked.
 */
class LayawayMoney
{
    public function __construct(
        private readonly PaymentLedger $payments,
        private readonly JournalPoster $journals,
    ) {}

    /**
     * @param  list<array{method: string, amount: string, reference?: ?string, wallet?: ?string}>  $tenders
     */
    public static function sum(array $tenders, string $currency): Money
    {
        return array_reduce($tenders, fn (Money $sum, array $t) => $sum->plus(Money::of((string) $t['amount'], $currency)), Money::zero($currency));
    }

    /**
     * Deposits taken (money in). Returns the new deposit total.
     *
     * @param  list<array{method: string, amount: string, reference?: ?string, wallet?: ?string}>  $tenders
     */
    public function deposit(TenantUser $actor, Layaway $layaway, array $tenders): string
    {
        return $this->move($actor, $layaway, $tenders, 'deposit');
    }

    /**
     * Deposits paid back (money out, cash from the cashier's drawer). Returns the new refund total.
     *
     * @param  list<array{method: string, amount: string, reference?: ?string, wallet?: ?string}>  $tenders
     */
    public function refund(TenantUser $actor, Layaway $layaway, array $tenders): string
    {
        return $this->move($actor, $layaway, $tenders, 'refund');
    }

    /** The part of the deposits kept on cancellation (no money moves; posted as other income). */
    public function forfeit(TenantUser $actor, Layaway $layaway, string $amount): void
    {
        if (Decimal::compare($amount, '0') <= 0) {
            return;
        }
        $row = $this->row($actor, $layaway, 'forfeit', null, $amount, null, null);
        $this->journals->queue('layaway_forfeit', $row->id);
    }

    /**
     * @param  list<array{method: string, amount: string, reference?: ?string, wallet?: ?string}>  $tenders
     */
    private function move(TenantUser $actor, Layaway $layaway, array $tenders, string $kind): string
    {
        $in = $kind === 'deposit';
        $total = $in ? $layaway->deposit_total : $layaway->refund_total;
        if ($tenders === []) {
            return $total;
        }
        $this->payments->requireSession($actor, $layaway->branch_id);
        foreach ($tenders as $tender) {
            $method = LedgerMethod::from($tender['method']);
            $reference = filled($tender['reference'] ?? null) ? trim((string) $tender['reference']) : null;
            $wallet = MobileWallet::forMethod($tender['method'], $tender['wallet'] ?? null);
            $amount = Money::of((string) $tender['amount'], $layaway->currency)->amount();
            $row = $this->row($actor, $layaway, $kind, $method->value, $amount, $reference, $wallet?->value);
            $this->payments->record($actor, $layaway->branch_id, [
                new LedgerEntry($in ? PaymentDirection::In : PaymentDirection::Out, $method, $amount, $layaway->customer_id, $reference, wallet: $wallet),
            ], new PaymentSource($in ? PaymentSource::LAYAWAY_DEPOSIT : PaymentSource::LAYAWAY_REFUND, $row->id, $layaway->number));
            $this->journals->queue($in ? 'layaway_deposit' : 'layaway_refund', $row->id);
            $total = Decimal::add($total, $amount, 2);
        }

        return $total;
    }

    private function row(TenantUser $actor, Layaway $layaway, string $kind, ?string $method, string $amount, ?string $reference, ?string $wallet): LayawayPayment
    {
        return LayawayPayment::query()->create([
            'id' => (string) Str::uuid7(),
            'organization_id' => $layaway->organization_id,
            'layaway_id' => $layaway->id,
            'kind' => $kind,
            'method' => $method,
            'wallet' => $wallet,
            'amount' => $amount,
            'reference' => $reference,
            'created_by' => $actor->getAuthIdentifier(),
            'created_at' => now(),
        ]);
    }
}
