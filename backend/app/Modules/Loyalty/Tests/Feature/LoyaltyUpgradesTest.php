<?php

namespace App\Modules\Loyalty\Tests\Feature;

use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Sms\Infrastructure\Models\SmsMessage;
use App\Modules\Users\Domain\Roles\SystemRole;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * LOY2: tiers with an earn bonus, the receipt's points summary, points that expire, birthday
 * points with their text message, and the settings' validation.
 */
class LoyaltyUpgradesTest extends TestCase
{
    use InteractsWithSales, InteractsWithTenancy, RefreshDatabase;

    public function test_tiers_add_a_bonus_and_the_receipt_carries_points_and_tier(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant('Alpha');
        $rice = $this->sellable($org, 'Rice', '125.00');
        $store = $this->mainStoreId($org);
        $rina = $this->customer($org, 'Rina');
        $this->actingAsUser($admin);
        $this->stockUp($store, $rice, '100');

        // Walk-in or program off: nothing on the receipt.
        $this->checkout($this->cart($store, [[$rice, '1']], [['cash', '125']], ['customer_id' => $rina->id]))->assertCreated()->assertJsonPath('data.receipt.loyalty', null);

        $this->putJson('/api/v1/loyalty/settings', [
            'is_enabled' => true, 'spend_amount' => '100', 'points_per_spend' => 1, 'point_value' => '1.00', 'min_redeem_points' => 0,
            'tiers' => [['name' => 'Gold', 'min_points' => 20, 'bonus_percent' => 50], ['name' => 'Silver', 'min_points' => 0, 'bonus_percent' => 0], ['name' => 'Platinum', 'min_points' => 100, 'bonus_percent' => 100]],
        ])->assertOk()
            ->assertJsonPath('data.tiers', [['name' => 'Silver', 'min_points' => 0, 'bonus_percent' => 0], ['name' => 'Gold', 'min_points' => 20, 'bonus_percent' => 50], ['name' => 'Platinum', 'min_points' => 100, 'bonus_percent' => 100]])
            ->assertJsonPath('data.expiry_months', null)
            ->assertJsonPath('data.birthday_points', 0);

        // 1,250 → 12 points as Silver, twice; the third sale is made as Gold (24 ≥ 20): 12 + 50 % = 18.
        $sale = fn () => $this->checkout($this->cart($store, [[$rice, '10']], [['cash', '1250']], ['customer_id' => $rina->id]))->assertCreated()->json('data');
        $sale();
        $this->assertSame(['earned' => 12, 'redeemed' => 0, 'balance' => 24, 'point_value' => '1.00', 'tier' => 'Gold', 'expiring' => null], $sale()['receipt']['loyalty']);
        $third = $sale();
        $this->assertSame(18, $third['receipt']['loyalty']['earned']);
        $this->assertSame(42, $third['receipt']['loyalty']['balance']);

        // Redeeming 10 shows on that receipt; the sale page carries the summary too.
        $fourth = $this->checkout($this->cart($store, [[$rice, '1']], [['loyalty_points', '10'], ['cash', '115']], ['customer_id' => $rina->id]))->assertCreated()->json('data');
        $this->assertSame(['earned' => 1, 'redeemed' => 10, 'balance' => 33], array_intersect_key($fourth['receipt']['loyalty'], array_flip(['earned', 'redeemed', 'balance'])));
        $this->getJson("/api/v1/sales/{$fourth['id']}")->assertOk()->assertJsonPath('data.receipt.loyalty.tier', 'Gold');

        $this->getJson("/api/v1/loyalty/customers/{$rina->id}")->assertOk()
            ->assertJsonPath('data.balance', 33)
            ->assertJsonPath('data.lifetime_earned', 43)
            ->assertJsonPath('data.tier', ['name' => 'Gold', 'bonus_percent' => 50])
            ->assertJsonPath('data.next_tier', ['name' => 'Platinum', 'points_needed' => 57])
            ->assertJsonPath('data.expiring', null);

        // Validation: at most 5 tiers, distinct names and thresholds, a bonus of at most 500 %.
        $tiers = fn (array $rows) => $this->putJson('/api/v1/loyalty/settings', ['tiers' => $rows])->assertUnprocessable();
        $tiers(array_map(fn (int $i) => ['name' => "T{$i}", 'min_points' => $i, 'bonus_percent' => 0], range(1, 6)))->assertJsonValidationErrors(['tiers'], 'error.details');
        $tiers([['name' => 'Gold', 'min_points' => 0, 'bonus_percent' => 0], ['name' => 'gold', 'min_points' => 10, 'bonus_percent' => 0]])->assertJsonValidationErrors(['tiers.0.name'], 'error.details');
        $tiers([['name' => 'A', 'min_points' => 10, 'bonus_percent' => 0], ['name' => 'B', 'min_points' => 10, 'bonus_percent' => 0]])->assertJsonValidationErrors(['tiers.0.min_points'], 'error.details');
        $tiers([['name' => 'A', 'min_points' => 10, 'bonus_percent' => 600]])->assertJsonValidationErrors(['tiers.0.bonus_percent'], 'error.details');
        $this->putJson('/api/v1/loyalty/settings', ['expiry_months' => 0])->assertUnprocessable()->assertJsonValidationErrors(['expiry_months'], 'error.details');
        // An empty list clears the tiers; a cashier cannot touch settings.
        $this->putJson('/api/v1/loyalty/settings', ['tiers' => []])->assertOk()->assertJsonPath('data.tiers', []);
        $this->getJson("/api/v1/loyalty/customers/{$rina->id}")->assertOk()->assertJsonPath('data.tier', null)->assertJsonPath('data.next_tier', null);
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]));
        $this->putJson('/api/v1/loyalty/settings', ['birthday_points' => 5])->assertForbidden();
    }

    public function test_points_expire_after_the_set_months_and_birthdays_are_credited_once_a_year(): void
    {
        config(['logging.channels.sms' => config('logging.channels.null')]);
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant('Alpha');
        $rice = $this->sellable($org, 'Rice', '125.00');
        $store = $this->mainStoreId($org);
        $rina = $this->customer($org, 'Rina');
        $this->inTenant($org, fn () => $rina->forceFill(['phone' => '01712345678'])->save());
        $this->actingAsUser($admin);
        $this->stockUp($store, $rice, '100');
        $this->patchJson('/api/v1/sms/settings', ['is_enabled' => true, 'driver' => 'log'])->assertOk();
        $this->patchJson("/api/v1/customers/{$rina->id}", ['date_of_birth' => '1990-07-15'])->assertOk()->assertJsonPath('data.date_of_birth', '1990-07-15');
        $this->patchJson("/api/v1/customers/{$rina->id}", ['date_of_birth' => '2999-01-01'])->assertUnprocessable()->assertJsonValidationErrors(['date_of_birth'], 'error.details');
        $this->putJson('/api/v1/loyalty/settings', [
            'is_enabled' => true, 'spend_amount' => '100', 'points_per_spend' => 1, 'point_value' => '1.00', 'expiry_months' => 6, 'birthday_points' => 50,
            'tiers' => [['name' => 'Gold', 'min_points' => 20, 'bonus_percent' => 50]],
        ])->assertOk()->assertJsonPath('data.expiry_months', 6)->assertJsonPath('data.birthday_points', 50);

        $sale = fn () => $this->checkout($this->cart($store, [[$rice, '10']], [['cash', '1250']], ['customer_id' => $rina->id]))->assertCreated();
        $this->travelTo(CarbonImmutable::parse('2026-01-10 06:00:00', 'UTC'));
        $sale(); // 12
        $this->travelTo(CarbonImmutable::parse('2026-03-10 06:00:00', 'UTC'));
        $sale(); // 12 → lifetime 24
        $this->travelTo(CarbonImmutable::parse('2026-05-10 06:00:00', 'UTC'));
        $sale(); // Gold: 18 → balance 42
        $this->travelTo(CarbonImmutable::parse('2026-06-01 06:00:00', 'UTC'));
        $this->checkout($this->cart($store, [[$rice, '1']], [['loyalty_points', '10'], ['cash', '115']], ['customer_id' => $rina->id]))->assertCreated(); // −10 + 1
        $this->assertSame(33, $this->balance($rina));

        // 15 July: points from before 15 January still unspent expire — 12 earned on 10 January,
        // less the 10 already spent → 2. Same day: Rina's birthday, 50 points and a text.
        $this->travelTo(CarbonImmutable::parse('2026-07-15 06:00:00', 'UTC')); // 12:00 in Dhaka
        $this->artisan('loyalty:daily')->expectsOutputToContain('Expired points on 1 account(s); credited 1 birthday(s).')->assertSuccessful();
        $this->assertSame(81, $this->balance($rina));
        $this->artisan('loyalty:daily')->expectsOutputToContain('Expired points on 0 account(s); credited 0 birthday(s).');
        $messages = SmsMessage::query()->withoutGlobalScopes()->where('purpose', 'birthday_points')->get();
        $this->assertCount(1, $messages);
        $this->assertSame('01712345678', $messages[0]->to_phone);
        $this->assertSame('Alpha: Happy birthday, Rina! We have added 50 points to your account. Enjoy them on your next visit.', $messages[0]->body);

        // 15 September: the 12 from 10 March go (24 credited before 15 March − 12 already debited).
        $this->travelTo(CarbonImmutable::parse('2026-09-15 06:00:00', 'UTC'));
        $this->artisan('loyalty:daily')->expectsOutputToContain('Expired points on 1 account(s); credited 0 birthday(s).');
        $this->assertSame(69, $this->balance($rina));

        // 20 October: the 18 from 10 May expire within 30 days (by 19 November); the ledger shows both movements.
        $this->travelTo(CarbonImmutable::parse('2026-10-20 06:00:00', 'UTC'));
        $account = $this->getJson("/api/v1/loyalty/customers/{$rina->id}")->assertOk()
            ->assertJsonPath('data.expiring', ['points' => 18, 'by' => '2026-11-19'])
            ->assertJsonPath('data.tier.name', 'Gold')
            ->json('data');
        $this->assertSame([['expiry', -12, 69], ['birthday', 50, 81], ['expiry', -2, 31]], array_map(fn (array $t) => [$t['type'], $t['points'], $t['balance_after']], array_slice($account['transactions'], 0, 3)));
        $this->assertSame('2026', $account['transactions'][1]['source_number']);

        // Next year's birthday is credited again; the year after a switched-off program is not.
        $this->travelTo(CarbonImmutable::parse('2027-07-15 06:00:00', 'UTC'));
        $this->artisan('loyalty:daily')->expectsOutputToContain('credited 1 birthday(s).');
        $this->putJson('/api/v1/loyalty/settings', ['birthday_points' => 0, 'expiry_months' => null])->assertOk();
        $this->travelTo(CarbonImmutable::parse('2028-07-15 06:00:00', 'UTC'));
        $this->artisan('loyalty:daily')->expectsOutputToContain('Expired points on 0 account(s); credited 0 birthday(s).');
    }

    private function balance(Customer $customer): int
    {
        return (int) $this->getJson("/api/v1/loyalty/balances?customer_ids[]={$customer->id}")->assertOk()->json("data.{$customer->id}");
    }
}
