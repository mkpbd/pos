<?php

namespace App\Modules\Layaways\Tests\Feature;

use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\Payments\Tests\Concerns\InteractsWithRegisters;
use App\Modules\Products\Infrastructure\Models\ProductVariant;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Sms\Infrastructure\Models\SmsMessage;
use App\Modules\Users\Domain\Roles\SystemRole;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * LAY1: goods set aside against a deposit at locked prices, paid off and collected as an
 * ordinary sale; or cancelled with the deposits refunded less a forfeit; reminders by SMS.
 */
class LayawayTest extends TestCase
{
    use InteractsWithRegisters, InteractsWithSales, InteractsWithTenancy, ReadsJournals, RefreshDatabase;

    public function test_a_layaway_sets_goods_aside_takes_deposits_and_is_collected_at_the_locked_prices(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant('Alpha');
        $rice = $this->sellable($org, 'Rice', '125.00');
        $store = $this->mainStoreId($org);
        $rina = $this->customer($org, 'Rina');
        $this->actingAsUser($admin);
        $this->stockUp($store, $rice, '10');
        $this->openSession($admin, $branch->id);
        $this->postFrom($org);

        $this->getJson('/api/v1/layaways/settings')->assertOk()
            ->assertJsonPath('data', ['is_enabled' => true, 'min_deposit_percent' => 20, 'max_days' => 30, 'forfeit_percent' => 0, 'reminder_days' => 3]);
        $this->putJson('/api/v1/layaways/settings', ['is_enabled' => true, 'min_deposit_percent' => 20, 'max_days' => 30, 'forfeit_percent' => 10, 'reminder_days' => 3])->assertOk();

        $in = fn (int $days) => CarbonImmutable::now('Asia/Dhaka')->addDays($days)->toDateString();
        $cart = fn (string $quantity, array $payments, array $extra = []) => $this->cart($store, [[$rice, $quantity]], $payments, $extra + ['customer_id' => $rina->id, 'due_date' => $in(10)]);

        // Refusals: no customer, a due date beyond the limit, a deposit under 20 %, more than is in stock.
        $this->lay($this->cart($store, [[$rice, '4']], [['cash', '100']], ['due_date' => $in(10)]))->assertUnprocessable()->assertJsonValidationErrors(['customer_id'], 'error.details');
        $this->lay($cart('4', [['cash', '100']], ['due_date' => $in(40)]))->assertJsonPath('error.code', 'LAYAWAY_DUE_DATE');
        $this->lay($cart('4', [['cash', '50']]))->assertJsonPath('error.code', 'LAYAWAY_DEPOSIT_TOO_SMALL')->assertJsonPath('error.details.minimum', '100.00');
        $this->lay($cart('20', [['cash', '500']]))->assertJsonPath('error.code', 'INSUFFICIENT_STOCK');

        // 4 × 125 = 500 laid away with 100 down: the goods leave the shelf, the cash is in the drawer and on the books.
        $layaway = $this->lay($cart('4', [['cash', '100']]))->assertCreated()->json('data');
        $this->assertSame('LAY-MAIN-000001', $layaway['number']);
        $this->assertSame(['open', '500.00', '100.00', '400.00', $in(10), false], [$layaway['status'], $layaway['total'], $layaway['deposit_total'], $layaway['balance'], $layaway['due_date'], $layaway['overdue']]);
        $this->assertSame(['Rice', '4.000', '125.00', 'catalog', '500.00'], array_values(array_intersect_key($layaway['lines'][0], array_flip(['product_name', 'quantity', 'unit_price', 'price_source', 'line_total']))));
        $this->assertSame('6.000', $this->onHand($store, $rice));
        $this->assertSame(['dr cash 100.00', "cr store_credit 100.00 customer:{$rina->id}"], $this->journalLines('layaway_deposit', $layaway['payments'][0]['id']));

        // The price goes up meanwhile; the layaway keeps 125. A second deposit, then the pickup paid in full.
        $this->inTenant($org, fn () => ProductVariant::query()->whereKey($rice->id)->update(['selling_price' => '150.00']));
        $this->deposit($layaway['id'], [['cash', '150']])->assertOk()->assertJsonPath('data.deposit_total', '250.00')->assertJsonPath('data.balance', '250.00');
        $this->deposit($layaway['id'], [['cash', '300']])->assertJsonPath('error.code', 'LAYAWAY_DEPOSIT_EXCEEDS_TOTAL');
        $this->complete($layaway['id'], [['cash', '100']])->assertJsonPath('error.code', 'LAYAWAY_BALANCE_DUE')->assertJsonPath('error.details.due', '150.00');

        $collected = $this->complete($layaway['id'], [['cash', '250']])->assertCreated()->json('data');
        $sale = $collected['sale'];
        $this->assertSame(['completed', $sale['id']], [$collected['layaway']['status'], $collected['layaway']['completed_sale']['id']]);
        $this->assertSame(['500.00', '0.00', '125.00', 'layaway'], [$sale['total'], $sale['due_total'], $sale['lines'][0]['unit_price'], $sale['lines'][0]['price_source']]);
        $this->assertSame([['layaway', '250.00', 'LAY-MAIN-000001'], ['cash', '250.00', null]], array_map(fn (array $p) => [$p['method'], $p['amount'], $p['reference']], $sale['payments']));
        $this->assertSame('6.000', $this->onHand($store, $rice));
        $lines = $this->journalLines('sale', $sale['id']);
        $this->assertContains("dr store_credit 250.00 customer:{$rina->id}", $lines);
        $this->assertContains('dr cash 250.00', $lines);

        // Done is done: no more deposits; the sale is returned, never cancelled.
        $this->deposit($layaway['id'], [['cash', '1']])->assertJsonPath('error.code', 'LAYAWAY_NOT_OPEN');
        $this->postJson("/api/v1/sales/{$sale['id']}/cancel", ['reason' => 'Oops'])->assertJsonPath('error.code', 'LAYAWAY_SALE_NOT_CANCELLABLE');
        $this->getJson('/api/v1/layaways?status=completed')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.number', 'LAY-MAIN-000001');
        $this->getJson('/api/v1/layaways?status=open')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson("/api/v1/layaways/{$layaway['id']}")->assertOk()->assertJsonCount(2, 'data.payments');
    }

    public function test_a_layaway_is_reminded_by_sms_and_cancelled_with_a_forfeit(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant('Alpha');
        $rice = $this->sellable($org, 'Rice', '125.00');
        $store = $this->mainStoreId($org);
        $rina = $this->customer($org, 'Rina');
        $this->actingAsUser($admin);
        $this->stockUp($store, $rice, '10');
        $this->openSession($admin, $branch->id);
        $this->postFrom($org);
        $this->putJson('/api/v1/layaways/settings', ['is_enabled' => true, 'min_deposit_percent' => 20, 'max_days' => 30, 'forfeit_percent' => 10, 'reminder_days' => 3])->assertOk();
        $this->patchJson('/api/v1/sms/settings', ['is_enabled' => true, 'driver' => 'log'])->assertOk();
        $this->inTenant($org, fn () => $rina->forceFill(['phone' => '01712345678'])->save());

        $due = CarbonImmutable::now('Asia/Dhaka')->addDays(3)->toDateString();
        $layaway = $this->lay($this->cart($store, [[$rice, '2']], [['cash', '100']], ['customer_id' => $rina->id, 'due_date' => $due]))->assertCreated()->json('data');
        $this->assertSame('8.000', $this->onHand($store, $rice));

        // Due in reminder_days days: one text today, not twice.
        $this->artisan('layaways:reminders --any-hour')->expectsOutputToContain('Queued 1 layaway reminder(s).')->assertSuccessful();
        $this->artisan('layaways:reminders --any-hour')->expectsOutputToContain('Queued 0 layaway reminder(s).');
        $messages = SmsMessage::query()->withoutGlobalScopes()->where('purpose', 'layaway_due')->get();
        $this->assertCount(1, $messages);
        $this->assertSame("Alpha: Dear Rina, Tk 150.00 is left to pay on layaway LAY-MAIN-000001 by {$due}. Please visit us to collect your items.", $messages[0]->body);

        // Cancelling: 10 % of the 100 deposit is kept, 90 goes back; the refunds must match exactly.
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        $this->actingAsUser($cashier);
        $this->cancel($layaway['id'], ['reason' => 'Changed her mind', 'refunds' => [['method' => 'cash', 'amount' => '90']]])->assertForbidden();
        $this->actingAsUser($admin);
        $this->cancel($layaway['id'], ['reason' => 'Changed her mind', 'refunds' => [['method' => 'cash', 'amount' => '100']]])->assertJsonPath('error.code', 'REFUND_MISMATCH')->assertJsonPath('error.details.refund_due', '90.00');

        $cancelled = $this->cancel($layaway['id'], ['reason' => 'Changed her mind', 'refunds' => [['method' => 'cash', 'amount' => '90']]])->assertOk()->json('data');
        $this->assertSame('cancelled', $cancelled['status']);
        $this->assertSame(['Changed her mind', '10.00', '90.00'], [$cancelled['cancellation']['reason'], $cancelled['cancellation']['forfeit_total'], $cancelled['cancellation']['refund_total']]);
        $this->assertSame(['deposit', 'refund', 'forfeit'], array_column($cancelled['payments'], 'kind'));
        $this->assertSame('10.000', $this->onHand($store, $rice));
        $this->assertSame(["dr store_credit 90.00 customer:{$rina->id}", 'cr cash 90.00'], $this->journalLines('layaway_refund', $cancelled['payments'][1]['id']));
        $this->assertSame(["dr store_credit 10.00 customer:{$rina->id}", 'cr other_income 10.00'], $this->journalLines('layaway_forfeit', $cancelled['payments'][2]['id']));
        $this->cancel($layaway['id'], ['reason' => 'Again', 'refunds' => []])->assertJsonPath('error.code', 'LAYAWAY_NOT_OPEN');

        // The forfeit can be waived by whoever cancels; a cancelled layaway is listed as such; another branch sees nothing.
        $second = $this->lay($this->cart($store, [[$rice, '1']], [['cash', '50']], ['customer_id' => $rina->id, 'due_date' => $due]))->assertCreated()->json('data');
        $this->cancel($second['id'], ['reason' => 'Waived', 'forfeit_amount' => '0', 'refunds' => [['method' => 'cash', 'amount' => '50']]])->assertOk()->assertJsonPath('data.cancellation.forfeit_total', '0.00');
        $this->getJson('/api/v1/layaways?status=cancelled')->assertOk()->assertJsonCount(2, 'data');
        $other = $this->provisionTenant('Beta');
        $this->actingAsUser($other['admin']);
        $this->getJson('/api/v1/layaways')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson("/api/v1/layaways/{$layaway['id']}")->assertNotFound();
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private function lay(array $payload): TestResponse
    {
        return $this->postJson('/api/v1/layaways', $payload, ['Idempotency-Key' => (string) Str::uuid()]);
    }

    /**
     * @param  list<array{0: string, 1: string}>  $payments
     */
    private function deposit(string $id, array $payments): TestResponse
    {
        return $this->postJson("/api/v1/layaways/{$id}/deposits", ['payments' => array_map(fn (array $p) => ['method' => $p[0], 'amount' => $p[1]], $payments)], ['Idempotency-Key' => (string) Str::uuid()]);
    }

    /**
     * @param  list<array{0: string, 1: string}>  $payments
     */
    private function complete(string $id, array $payments): TestResponse
    {
        return $this->postJson("/api/v1/layaways/{$id}/complete", ['payments' => array_map(fn (array $p) => ['method' => $p[0], 'amount' => $p[1]], $payments)], ['Idempotency-Key' => (string) Str::uuid()]);
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private function cancel(string $id, array $payload): TestResponse
    {
        return $this->postJson("/api/v1/layaways/{$id}/cancel", $payload, ['Idempotency-Key' => (string) Str::uuid()]);
    }

    private function onHand(string $storeId, ProductVariant $variant): string
    {
        return (string) DB::table('stock_levels')->where('store_id', $storeId)->where('variant_id', $variant->id)->sum('quantity');
    }

    public function test_reading_layaways_needs_till_or_sales_access(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $rice = $this->sellable($org, 'Rice', '100.00');
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $this->stockUp($store, $rice, '5');
        $this->openSession($admin, $branch->id);
        $id = $this->lay($this->cart($store, [[$rice, '1']], [['cash', '50']], [
            'customer_id' => $this->customer($org, 'Rina')->id, 'due_date' => CarbonImmutable::now('Asia/Dhaka')->addDays(5)->toDateString(),
        ]))->assertCreated()->json('data.id');
        $urls = ['/api/v1/layaways/settings', '/api/v1/layaways', "/api/v1/layaways/{$id}"];

        // pos.sell or sales.view.
        foreach ([SystemRole::Cashier, SystemRole::Accountant] as $role) {
            $this->actingAsUser($this->createUserWithRole($org, $role, [$branch->id]));
            foreach ($urls as $url) {
                $this->getJson($url)->assertOk();
            }
        }
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::InventoryManager, [$branch->id]));
        foreach ($urls as $url) {
            $this->getJson($url)->assertForbidden();
        }
    }
}
