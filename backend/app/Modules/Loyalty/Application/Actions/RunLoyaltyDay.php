<?php

namespace App\Modules\Loyalty\Application\Actions;

use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Loyalty\Application\Services\PointsExpiry;
use App\Modules\Loyalty\Application\Services\PointsLedger;
use App\Modules\Loyalty\Infrastructure\Models\LoyaltyAccount;
use App\Modules\Loyalty\Infrastructure\Models\LoyaltySettings;
use App\Modules\Loyalty\Infrastructure\Models\LoyaltyTransaction;
use App\Modules\Shared\Domain\BangladeshMobile;
use App\Modules\Sms\Application\Contracts\SmsSender;
use App\Modules\Storefront\Application\Queries\StorefrontConfig;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * LOY2: the loyalty program's daily work for one organization (the caller runs it in the
 * tenant's scope, once per local day each):
 *
 *   - expire(): points older than `expiry_months` still on an account are written off
 *     (`expiry`, negative; see PointsExpiry);
 *   - birthdays(): every customer whose date of birth is today (local) gets `birthday_points`
 *     (`birthday`, once per year), and the `birthday_points` text when SMS is set up.
 */
class RunLoyaltyDay
{
    public function __construct(
        private readonly PointsLedger $ledger,
        private readonly PointsExpiry $expiry,
        private readonly SmsSender $sms,
        private readonly StorefrontConfig $storefront,
    ) {}

    /**
     * @return int accounts that lost points
     */
    public function expire(string $organizationId, CarbonImmutable $now): int
    {
        $settings = LoyaltySettings::query()->first();
        if ($settings === null || ! $settings->is_enabled || $settings->expiry_months === null) {
            return 0;
        }
        $cutoff = PointsExpiry::cutoff($now, $settings->expiry_months);
        $expired = 0;
        LoyaltyAccount::query()->where('balance', '>', 0)->chunkById(200, function (Collection $accounts) use ($cutoff, $settings, &$expired) {
            foreach ($accounts as $account) {
                try {
                    $expired += DB::transaction(function () use ($account, $cutoff, $settings) {
                        $points = $this->expiry->expirable($account->customer_id, $cutoff);
                        if ($points <= 0) {
                            return 0;
                        }
                        $this->ledger->post($account->customer_id, -$points, [
                            'type' => 'expiry', 'source_type' => 'expiry', 'source_number' => $cutoff->toDateString(),
                            'notes' => "Points older than {$settings->expiry_months} months",
                        ]);

                        return 1;
                    });
                } catch (Throwable $e) {
                    report($e);
                }
            }
        });

        return $expired;
    }

    /**
     * @return int customers credited
     */
    public function birthdays(string $organizationId, CarbonImmutable $today): int
    {
        $settings = LoyaltySettings::query()->first();
        if ($settings === null || ! $settings->is_enabled || $settings->birthday_points <= 0) {
            return 0;
        }
        $year = $today->format('Y');
        $text = $this->sms->ready($organizationId) && $this->sms->templateEnabled($organizationId, SmsSender::BIRTHDAY_POINTS);
        $credited = 0;
        Customer::query()->where('is_active', true)->whereNotNull('date_of_birth')
            ->whereRaw('EXTRACT(MONTH FROM date_of_birth) = ? AND EXTRACT(DAY FROM date_of_birth) = ?', [$today->month, $today->day])
            ->chunkById(200, function (Collection $customers) use ($organizationId, $settings, $year, $text, &$credited) {
                foreach ($customers as $customer) {
                    try {
                        $credited += DB::transaction(function () use ($organizationId, $settings, $year, $text, $customer) {
                            $already = LoyaltyTransaction::query()->where('customer_id', $customer->id)->where('type', 'birthday')->where('source_number', $year)->exists();
                            if ($already) {
                                return 0;
                            }
                            $this->ledger->post($customer->id, $settings->birthday_points, [
                                'type' => 'birthday', 'source_type' => 'birthday', 'source_number' => $year, 'notes' => 'Happy birthday!',
                            ]);
                            $phone = BangladeshMobile::normalize($customer->phone);
                            if ($text && $phone !== null) {
                                $this->sms->queue($organizationId, $phone, SmsSender::BIRTHDAY_POINTS, $this->sms->renderTemplate($organizationId, SmsSender::BIRTHDAY_POINTS, $this->locale(), [
                                    'name' => $customer->name, 'points' => (string) $settings->birthday_points,
                                ]), "birthday_points:{$customer->id}:{$year}", 'customer', $customer->id);
                            }

                            return 1;
                        });
                    } catch (Throwable $e) {
                        report($e);
                    }
                }
            });

        return $credited;
    }

    /** The store's default language (Bangla only while Bangla is on), as for digital receipts. */
    private function locale(): string
    {
        $settings = $this->storefront->settings();

        return $settings->bangla_enabled && $settings->default_locale === 'bn' ? 'bn' : 'en';
    }
}
