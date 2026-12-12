<?php

namespace App\Modules\Reports\Tests\Feature;

use App\Modules\Reports\Tests\Concerns\BuildsReportData;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * R2: sales by hour, stock transfers, loyalty liability and register sessions on hand-computed
 * data (Asia/Dhaka; "today" is 7 Nov 2026).
 */
class R2ReportsTest extends TestCase
{
    use BuildsReportData, InteractsWithTenancy, RefreshDatabase;

    public function test_sales_by_hour_has_every_hour_of_the_day_in_shop_time(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $juice = $this->sellable($org, 'Juice', '10.00');
        $store = $this->mainStoreId($org);
        $this->travelTo($this->dhaka('2026-11-01 10:00'));
        $this->stockUp($store, $juice, '20', '4.00');

        $this->travelTo($this->dhaka('2026-11-03 09:30'));
        $first = $this->checkout($this->cart($store, [[$juice, '2']], [['cash', '20']]))->assertCreated()->json('data');
        $this->travelTo($this->dhaka('2026-11-03 09:50'));
        $this->checkout($this->cart($store, [[$juice, '1']], [['cash', '10']]))->assertCreated();
        $this->travelTo($this->dhaka('2026-11-03 14:10'));
        $this->checkout($this->cart($store, [[$juice, '3']], [['cash', '30']]))->assertCreated();
        $this->travelTo($this->dhaka('2026-11-03 15:05'));
        $this->posReturn($first['id'], [[$first['lines'][0]['id'], '1']], [['cash', '10']])->assertCreated();
        // 23:30 local is the next UTC day: still 3 Nov, hour 23, for the shop.
        $this->travelTo($this->dhaka('2026-11-03 23:30'));
        $this->checkout($this->cart($store, [[$juice, '1']], [['cash', '10']]))->assertCreated();
        $this->travelTo($this->dhaka('2026-11-07 10:00'));

        $response = $this->report('sales_hourly', ['date_from' => '2026-11-03', 'date_to' => '2026-11-03'])->assertOk();
        $response->assertJsonCount(24, 'data')->assertJsonPath('data.0.hour', '00:00–00:59')->assertJsonPath('data.0.orders', 0)->assertJsonPath('data.0.net_sales', '0.00')->assertJsonPath('data.0.share', '0.00');
        $rows = collect($response->json('data'))->keyBy('hour')->all();
        $this->assertSame([2, '3.000', '30.00', '30.00', '15.00', '50.00'], [$rows['09:00–09:59']['orders'], $rows['09:00–09:59']['quantity'], $rows['09:00–09:59']['gross_sales'], $rows['09:00–09:59']['net_sales'], $rows['09:00–09:59']['average_ticket'], $rows['09:00–09:59']['share']]);
        $this->assertSame([1, '30.00'], [$rows['14:00–14:59']['orders'], $rows['14:00–14:59']['net_sales']]);
        $this->assertSame([0, '10.00', '-10.00'], [$rows['15:00–15:59']['orders'], $rows['15:00–15:59']['returns'], $rows['15:00–15:59']['net_sales']]);
        $this->assertSame([1, '10.00'], [$rows['23:00–23:59']['orders'], $rows['23:00–23:59']['net_sales']]);
        $this->assertSame([4, '60.00', '10.00', '70.00', '100.00'], [$response->json('meta.totals.orders'), $response->json('meta.totals.net_sales'), $response->json('meta.totals.returns'), $response->json('meta.totals.gross_sales'), $response->json('meta.totals.share')]);

        // Online only: nothing sold, every hour zero and no share.
        $online = $this->report('sales_hourly', ['date_from' => '2026-11-03', 'date_to' => '2026-11-03', 'channel' => 'online'])->assertOk();
        $online->assertJsonCount(24, 'data')->assertJsonPath('data.9.orders', 0)->assertJsonPath('data.9.share', null)->assertJsonPath('meta.totals.net_sales', '0.00');
    }

    public function test_stock_transfers_list_what_was_sent_received_damaged_and_lost(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $main] = $this->provisionTenant();
        $north = $this->createBranch($org, 'NORTH');
        $variant = $this->stockedVariant($org);
        $from = $this->mainStoreId($org);
        $to = $north->stores()->firstOrFail()->id;
        $this->actingAsUser($admin);
        $this->travelTo($this->dhaka('2026-11-01 10:00'));
        $this->adjust($from, 'opening', ['variant_id' => $variant->id, 'quantity' => '10', 'unit_cost' => '6.50']);
        $send = fn (string $quantity) => $this->postJson('/api/v1/inventory/transfers', ['from_store_id' => $from, 'to_store_id' => $to, 'lines' => [['variant_id' => $variant->id, 'quantity' => $quantity]]])
            ->assertCreated()->json('data');

        $this->travelTo($this->dhaka('2026-11-02 10:00'));
        $full = $send('4');
        $this->postJson("/api/v1/inventory/transfers/{$full['id']}/receive")->assertOk();
        $this->travelTo($this->dhaka('2026-11-03 10:00'));
        $short = $send('3');
        $this->postJson("/api/v1/inventory/transfers/{$short['id']}/receive", ['lines' => [['line_id' => $short['lines'][0]['id'], 'received_quantity' => '2', 'damaged_quantity' => '1']]])->assertOk();
        $this->travelTo($this->dhaka('2026-11-04 10:00'));
        $cancelled = $send('1');
        $this->postJson("/api/v1/inventory/transfers/{$cancelled['id']}/cancel")->assertOk();
        $this->travelTo($this->dhaka('2026-11-07 10:00'));

        $range = ['date_from' => '2026-11-01', 'date_to' => '2026-11-07'];
        $response = $this->report('stock_transfers', $range)->assertOk();
        $response->assertJsonCount(3, 'data')->assertJsonPath('data.0.document', $cancelled['number'])->assertJsonPath('data.0.status', 'Cancelled')
            ->assertJsonPath('data.0.document_type', 'stock_transfer')->assertJsonPath('data.0.document_id', $cancelled['id'])
            ->assertJsonPath('meta.totals', ['transfers' => 3, 'quantity' => '8.000', 'received_quantity' => '6.000', 'damaged_quantity' => '1.000', 'short_quantity' => '0.000', 'value' => '52.00', 'loss_total' => '6.50']);
        $this->assertStringStartsWith('2026-11-04T10:00:00+06:00', $response->json('data.0.date'));
        $rows = $this->rowsBy('stock_transfers', $range, 'document');
        $this->assertSame(['Received', 1, '4.000', '4.000', '0.000', '0.000', '26.00', '0.00'], array_values(array_intersect_key($rows[$full['number']], array_flip(['status', 'lines', 'quantity', 'received_quantity', 'damaged_quantity', 'short_quantity', 'value', 'loss_total']))));
        $this->assertSame(['3.000', '2.000', '1.000', '0.000', '19.50', '6.50'], array_values(array_intersect_key($rows[$short['number']], array_flip(['quantity', 'received_quantity', 'damaged_quantity', 'short_quantity', 'value', 'loss_total']))));
        $this->assertNull($rows[$cancelled['number']]['received_quantity']);
        $this->assertStringContainsString('Main Store', $rows[$full['number']]['from_store']);
        $this->assertSame($to, $rows[$full['number']]['to_store_id']);

        $this->report('stock_transfers', $range + ['status' => 'cancelled'])->assertJsonCount(1, 'data')->assertJsonPath('meta.totals.transfers', 1);
        $this->report('stock_transfers', $range + ['store_id' => $to])->assertJsonCount(3, 'data');
        $this->report('stock_transfers', $range + ['branch_id' => $north->id])->assertJsonCount(3, 'data');
        $this->report('stock_transfers', $range + ['branch_id' => $main->id])->assertJsonCount(3, 'data');
        $this->report('stock_transfers', ['date_from' => '2026-11-03', 'date_to' => '2026-11-03', 'sort' => 'quantity'])->assertJsonCount(1, 'data')->assertJsonPath('data.0.document', $short['number']);
        $this->report('stock_transfers', $range + ['sort' => 'lines'])->assertStatus(422);

        // Another organization sees none of it.
        ['admin' => $other] = $this->provisionTenant('Other Shop');
        $this->actingAsUser($other)->report('stock_transfers', $range)->assertOk()->assertJsonCount(0, 'data')->assertJsonPath('meta.totals.transfers', 0);
    }

    public function test_loyalty_liability_values_every_balance_at_the_point_value(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $this->travelTo($this->dhaka('2026-11-07 10:00'));
        $rice = $this->sellable($org, 'Rice', '125.00');
        $store = $this->mainStoreId($org);
        $this->stockUp($store, $rice, '100');
        $rina = $this->customer($org, 'Rina');
        $karim = $this->customer($org, 'Karim');
        $this->putJson('/api/v1/loyalty/settings', [
            'is_enabled' => true, 'spend_amount' => '100', 'points_per_spend' => 1, 'point_value' => '0.50', 'min_redeem_points' => 0,
            'tiers' => [['name' => 'Silver', 'min_points' => 0, 'bonus_percent' => 0], ['name' => 'Gold', 'min_points' => 20, 'bonus_percent' => 0]],
        ])->assertOk();

        // Rina: 12 + 12 points (Gold at 24). Karim: 12 points, then redeems 10 (5.00 at 0.50 a point) and earns 1 → 3 left.
        $ten = fn (string $customerId) => $this->checkout($this->cart($store, [[$rice, '10']], [['cash', '1250']], ['customer_id' => $customerId]))->assertCreated();
        $ten($rina->id);
        $ten($rina->id);
        $ten($karim->id);
        $this->checkout($this->cart($store, [[$rice, '1']], [['loyalty_points', '5'], ['cash', '120']], ['customer_id' => $karim->id]))->assertCreated();

        $response = $this->report('loyalty_liability')->assertOk();
        $response->assertJsonCount(2, 'data')->assertJsonPath('data.0.customer', 'Rina')
            ->assertJsonPath('meta.totals', ['customers' => 2, 'balance' => 27, 'lifetime_earned' => 37, 'lifetime_redeemed' => 10, 'value' => '13.50'])
            ->assertJsonPath('meta.point_value', '0.50')->assertJsonPath('meta.program_enabled', true);
        $rows = collect($response->json('data'))->keyBy('customer')->all();
        $this->assertSame(['Gold', 24, '12.00', 24, 0, '2026-11-07'], array_values(array_intersect_key($rows['Rina'], array_flip(['tier', 'balance', 'value', 'lifetime_earned', 'lifetime_redeemed', 'last_activity_on']))));
        $this->assertSame(['Silver', 3, '1.50', 13, 10], array_values(array_intersect_key($rows['Karim'], array_flip(['tier', 'balance', 'value', 'lifetime_earned', 'lifetime_redeemed']))));
        $this->assertSame($rina->code, $rows['Rina']['code']);

        $this->report('loyalty_liability', ['customer_id' => $karim->id])->assertJsonCount(1, 'data')->assertJsonPath('meta.totals.balance', 3);

        // The program switched off: the points are still owed.
        $this->putJson('/api/v1/loyalty/settings', ['is_enabled' => false, 'spend_amount' => '100', 'points_per_spend' => 1, 'point_value' => '0.50', 'min_redeem_points' => 0])->assertOk();
        $this->report('loyalty_liability')->assertJsonCount(2, 'data')->assertJsonPath('meta.program_enabled', false);
    }

    public function test_register_sessions_list_each_z_report(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $register = $this->register($org->id, $branch->id, 'T1');
        $juice = $this->sellable($org, 'Juice', '10.00');
        $store = $this->mainStoreId($org);
        $this->travelTo($this->dhaka('2026-11-01 10:00'));
        $this->stockUp($store, $juice, '20', '4.00');
        $move = fn (string $sessionId, array $body) => $this->postJson("/api/v1/register-sessions/{$sessionId}/cash-movements", $body, ['Idempotency-Key' => (string) Str::uuid()])->assertOk();

        $this->travelTo($this->dhaka('2026-11-05 09:00'));
        $first = $this->postJson("/api/v1/cash-registers/{$register->id}/sessions", ['opening_float' => '500'])->assertCreated()->json('data');
        $this->checkout($this->cart($store, [[$juice, '2']], [['cash', '20']]))->assertCreated();
        $this->checkout($this->cart($store, [[$juice, '3']], [['cash', '30']]))->assertCreated();
        $move($first['id'], ['direction' => 'out', 'amount' => '100', 'reason' => 'Bank']);
        $move($first['id'], ['direction' => 'out', 'amount' => '200', 'reason' => 'Drop', 'kind' => 'safe_drop']);
        $this->travelTo($this->dhaka('2026-11-05 21:00'));
        $this->postJson("/api/v1/register-sessions/{$first['id']}/close", ['counted_cash' => '240'])->assertOk()->assertJsonPath('data.variance', '-10.00');

        $this->travelTo($this->dhaka('2026-11-06 09:00'));
        $second = $this->postJson("/api/v1/cash-registers/{$register->id}/sessions", ['opening_float' => '100'])->assertCreated()->json('data');
        $this->checkout($this->cart($store, [[$juice, '2']], [['cash', '20']]))->assertCreated();
        $this->travelTo($this->dhaka('2026-11-07 10:00'));

        $range = ['date_from' => '2026-11-01', 'date_to' => '2026-11-07'];
        $response = $this->report('register_sessions', $range)->assertOk();
        $response->assertJsonCount(2, 'data')->assertJsonPath('data.0.document', $second['number'])->assertJsonPath('data.0.document_type', 'register_session')->assertJsonPath('data.0.document_id', $second['id'])
            ->assertJsonPath('meta.totals', ['sessions' => 2, 'sales' => 3, 'takings' => '70.00', 'opening_float' => '600.00', 'cash_in' => '70.00', 'cash_out' => '300.00', 'safe_drops' => '200.00', 'expected_cash' => '370.00', 'counted_cash' => '240.00', 'variance' => '-10.00']);
        $rows = collect($response->json('data'))->keyBy('document')->all();
        $closed = $rows[$first['number']];
        $this->assertSame(['Closed', 2, '50.00', '500.00', '50.00', '300.00', '200.00', '250.00', '240.00', '-10.00', 'T1 — Till T1'],
            [$closed['status'], $closed['sales'], $closed['takings'], $closed['opening_float'], $closed['cash_in'], $closed['cash_out'], $closed['safe_drops'], $closed['expected_cash'], $closed['counted_cash'], $closed['variance'], $closed['register']]);
        $this->assertSame($admin->name, $closed['cashier']);
        $this->assertStringStartsWith('2026-11-05T09:00:00+06:00', $closed['opened_at']);
        $this->assertStringStartsWith('2026-11-05T21:00:00+06:00', $closed['closed_at']);
        $open = $rows[$second['number']];
        $this->assertSame(['Open', 1, '20.00', '120.00', null, null, null], [$open['status'], $open['sales'], $open['takings'], $open['expected_cash'], $open['counted_cash'], $open['variance'], $open['closed_at']]);

        $this->report('register_sessions', $range + ['status' => 'closed'])->assertJsonCount(1, 'data')->assertJsonPath('meta.totals.sessions', 1);
        $this->report('register_sessions', $range + ['cashier_id' => $admin->id])->assertJsonCount(2, 'data');
        $this->report('register_sessions', $range + ['sort' => 'expected_cash'])->assertJsonPath('data.0.document', $second['number']);
        $this->report('register_sessions', ['date_from' => '2026-11-06', 'date_to' => '2026-11-07'])->assertJsonCount(1, 'data');
    }
}
