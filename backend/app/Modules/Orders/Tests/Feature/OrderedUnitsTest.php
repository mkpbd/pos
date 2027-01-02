<?php

namespace App\Modules\Orders\Tests\Feature;

use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Application\Contracts\OrderedUnits;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Orders\Tests\Concerns\BuildsCustomerOrders;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * SGP1: units of web orders per product, for the store's popularity figures ("Popular
 * products", best sellers, the popularity sort) — orders that stand as sales, less what came back.
 */
class OrderedUnitsTest extends TestCase
{
    use ActsAsShopper, BuildsCheckout, BuildsCustomerOrders, BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        $this->buildShop();
    }

    /**
     * @return array<string, array{0: string, 1: string}> [recent, total] by SKU
     */
    private function units(string $organizationId): array
    {
        $skus = DB::table('product_variants')->pluck('sku', 'product_id')->all();
        $units = [];
        foreach (app(OrderedUnits::class)->byProduct($organizationId, now()->subDays(30)) as $product => $row) {
            $units[$skus[$product]] = [$row['recent'], $row['total']];
        }
        ksort($units);

        return $units;
    }

    /**
     * A return of an order line, straight into the tables the projection reads.
     */
    private function returned(string $number, string $sku, string $quantity, string $status): void
    {
        $order = $this->orderModel($number);
        $line = DB::table('order_lines')->where('order_id', $order->id)->where('sku', $sku)->first();
        $id = (string) Str::uuid();
        DB::table('order_returns')->insert([
            'id' => $id, 'organization_id' => $order->organization_id, 'order_id' => $order->id, 'number' => 'RTN-'.Str::random(6),
            'status' => $status, 'reason_code' => 'damaged', 'requested_by' => 'staff', 'currency' => 'BDT', 'items_amount' => '0', 'refund_amount' => '0',
            'approved_at' => now(), 'received_at' => now(), 'refunded_at' => now(), 'refund_method' => 'cash', 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('order_return_lines')->insert([
            'id' => (string) Str::uuid(), 'organization_id' => $order->organization_id, 'return_id' => $id, 'order_line_id' => $line->id,
            'quantity' => $quantity, 'requested_quantity' => $quantity, 'amount' => '0', 'tax_amount' => '0', 'cost_total' => '0', 'created_at' => now(),
        ]);
    }

    public function test_units_of_orders_that_stand_as_sales_less_what_came_back(): void
    {
        $org = $this->tenant['organization']->id;
        $kept = $this->customerOrder(['JUICE' => 3, 'RICE' => 2]);
        $old = $this->customerOrder(['JUICE' => 2]);
        $this->customerOrder(['PILLS' => 1], 'bank_transfer'); // awaiting payment
        $refunded = $this->customerOrder(['SHIRT' => 1]);
        $cancelled = $this->customerOrder(['SHIRT' => 1]);
        DB::table('orders')->where('id', $this->orderModel($old)->id)->update(['placed_at' => now()->subDays(40)]);
        DB::table('orders')->where('id', $this->orderModel($refunded)->id)->update(['payment_status' => 'refunded']);
        DB::table('orders')->where('id', $this->orderModel($cancelled)->id)->update(['status' => 'cancelled']);

        $this->assertSame(['JUICE' => ['3.000', '5.000'], 'RICE' => ['2.000', '2.000']], $this->units($org));

        // Only goods that came back count, in the period of their order; a request alone does not.
        $this->returned($kept, 'JUICE', '1', 'received');
        $this->returned($kept, 'RICE', '2', 'refunded');
        $this->returned($kept, 'JUICE', '1', 'requested');
        $this->returned($old, 'JUICE', '1', 'received');
        $this->assertSame(['JUICE' => ['2.000', '3.000'], 'RICE' => ['0.000', '0.000']], $this->units($org));

        // The customer refused the parcel: the order stays "shipped" until staff cancel it.
        $refused = $this->orderModel($this->customerOrder(['SHIRT' => 2]));
        DB::table('orders')->where('id', $refused->id)->update(['status' => 'shipped', 'shipped_at' => now()]);
        $this->assertSame(['2.000', '2.000'], $this->units($org)['SHIRT']);
        DB::table('shipments')->insert([
            'id' => (string) Str::uuid7(), 'organization_id' => $refused->organization_id, 'order_id' => $refused->id, 'courier_name' => 'Pathao',
            'status' => 'returned', 'cod_amount' => $refused->total, 'shipped_at' => now(), 'returned_at' => now(), 'created_at' => now(), 'updated_at' => now(),
        ]);
        $this->assertArrayNotHasKey('SHIRT', $this->units($org));

        $other = $this->openStore('Other Shop', 'other.test');
        $this->assertSame([], $this->units($other['organization']->id));
    }

    public function test_web_orders_make_a_product_popular(): void
    {
        $this->customerOrder(['RICE' => 4, 'JUICE' => 1]);
        $this->artisan('storefront:refresh-product-stats')->assertSuccessful();

        $stats = DB::table('product_stats')->join('product_variants', 'product_variants.product_id', '=', 'product_stats.product_id')->pluck('units_sold_30d', 'sku');
        $this->assertSame(['4.000', '1.000'], [Decimal::round((string) $stats['RICE'], 3), Decimal::round((string) $stats['JUICE'], 3)]);
        $this->assertSame(['Rice', 'Juice'], array_slice(array_column($this->getJson($this->storeUrl('products?sort=popularity'))->assertOk()->json('data'), 'name'), 0, 2));
        $groups = collect($this->getJson($this->storeUrl('shop-groups'))->assertOk()->json('data.groups'))->keyBy('title');
        $this->assertSame(['Rice', 'Juice'], array_column($groups['Popular products']['products'], 'name'));
    }
}
