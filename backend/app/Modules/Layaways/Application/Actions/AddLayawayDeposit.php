<?php

namespace App\Modules\Layaways\Application\Actions;

use App\Modules\Layaways\Application\Services\LayawayMoney;
use App\Modules\Layaways\Domain\LayawayStatus;
use App\Modules\Layaways\Infrastructure\Models\Layaway;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Domain\ValueObjects\Money;
use Illuminate\Support\Facades\DB;

/**
 * LAY1: a further deposit on an open layaway (up to what is left to pay).
 */
class AddLayawayDeposit
{
    public function __construct(private readonly LayawayMoney $money) {}

    /**
     * @param  list<array{method: string, amount: string, reference?: ?string, wallet?: ?string}>  $tenders
     *
     * @throws BusinessRuleViolation LAYAWAY_NOT_OPEN, LAYAWAY_DEPOSIT_EXCEEDS_TOTAL, CASH_SESSION_REQUIRED
     */
    public function __invoke(TenantUser $actor, Layaway $layaway, array $tenders): Layaway
    {
        return DB::transaction(function () use ($actor, $layaway, $tenders) {
            /** @var Layaway $locked */
            $locked = Layaway::query()->whereKey($layaway->id)->lockForUpdate()->firstOrFail();
            if ($locked->status !== LayawayStatus::Open) {
                throw new BusinessRuleViolation('LAYAWAY_NOT_OPEN', "{$locked->number} is {$locked->status->value}; no more deposits can be taken.");
            }
            $balance = Money::of(Decimal::sub($locked->total, $locked->deposit_total, 2), $locked->currency);
            $deposit = LayawayMoney::sum($tenders, $locked->currency);
            if ($deposit->greaterThan($balance)) {
                throw new BusinessRuleViolation('LAYAWAY_DEPOSIT_EXCEEDS_TOTAL', "Only {$balance->amount()} is left to pay on {$locked->number}.", ['balance' => $balance->amount()]);
            }
            $locked->deposit_total = $this->money->deposit($actor, $locked, $tenders);
            $locked->save();

            return $locked;
        });
    }
}
