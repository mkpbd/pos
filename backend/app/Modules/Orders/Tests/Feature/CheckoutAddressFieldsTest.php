<?php

namespace App\Modules\Orders\Tests\Feature;

use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * TH1: the checkout's address fields — the district's upazilas and thanas, the division
 * (required / optional / hidden: taken from the district when left out) and the postcode
 * (optional / hidden), set in the store settings and carried by the bootstrap.
 */
class CheckoutAddressFieldsTest extends TestCase
{
    use ActsAsShopper, BuildsCheckout, BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        $this->buildShop();
    }

    /**
     * @param  array<string, mixed>  $settings
     */
    private function storeSettings(array $settings): TestResponse
    {
        $this->actingAsUser($this->tenant['admin']);
        $response = $this->patchJson('/api/v1/storefront/settings', $settings);
        $this->asVisitor();

        return $response;
    }

    public function test_thanas_of_a_district_in_either_language(): void
    {
        $thanas = $this->browse('GET', $this->storeUrl('geo/thanas?district='.self::DHAKA))->assertOk()
            ->assertHeader('Cache-Control', 'max-age=86400, public')
            ->json('data');
        $names = array_column($thanas, 'name');
        // Upazilas and the city's thanas, by name.
        $this->assertContains('Savar', $names);
        $this->assertContains('Dhanmondi', $names);
        $this->assertContains('Mirpur', $names);
        $sorted = $names;
        sort($sorted);
        $this->assertSame($sorted, $names);
        $this->assertSame(['id', 'name', 'name_bn'], array_keys($thanas[0]));

        $bn = $this->browse('GET', $this->storeUrl('geo/thanas?district='.self::DHAKA.'&lang=bn'))->assertOk()->json('data');
        $dhanmondi = collect($bn)->firstWhere('name_bn', 'ধানমন্ডি');
        $this->assertSame('ধানমন্ডি', $dhanmondi['name']);

        $this->browse('GET', $this->storeUrl('geo/thanas'))->assertStatus(422);
        $this->assertSame([], $this->browse('GET', $this->storeUrl('geo/thanas?district=999'))->assertOk()->json('data'));
        // Every district has its upazilas.
        $this->assertSame(64, DB::table('geo_thanas')->distinct()->count('district_id'));
    }

    public function test_settings_and_bootstrap_carry_the_address_fields(): void
    {
        $this->actingAsUser($this->tenant['admin']);
        $this->getJson('/api/v1/storefront/settings')->assertOk()
            ->assertJsonPath('data.checkout_division', 'optional')
            ->assertJsonPath('data.checkout_postcode', 'optional')
            ->assertJsonPath('data.checkout_area', 'list');
        $this->patchJson('/api/v1/storefront/settings', ['checkout_division' => 'sometimes', 'checkout_postcode' => 'required', 'checkout_area' => 'map'])->assertStatus(422)
            ->assertJsonValidationErrors(['checkout_division', 'checkout_postcode', 'checkout_area'], 'error.details');
        $this->patchJson('/api/v1/storefront/settings', ['checkout_division' => 'hidden', 'checkout_postcode' => 'hidden', 'checkout_area' => 'text'])->assertOk()
            ->assertJsonPath('data.checkout_division', 'hidden')
            ->assertJsonPath('data.checkout_postcode', 'hidden')
            ->assertJsonPath('data.checkout_area', 'text');
        $audit = DB::table('audit_logs')->where('action', 'storefront.settings_updated')->pluck('new_values')->implode(' ');
        $this->assertStringContainsString('checkout_division', $audit);
        $this->asVisitor();

        $this->browse('GET', $this->storeUrl('bootstrap'))->assertOk()
            ->assertJsonPath('data.checkout.division', 'hidden')
            ->assertJsonPath('data.checkout.postcode', 'hidden')
            ->assertJsonPath('data.checkout.area', 'text');
    }

    public function test_an_optional_division_is_taken_from_the_district(): void
    {
        $this->addToCart('SHIRT', 1);
        $address = ['division_id' => null, 'area' => 'Savar'] + $this->inlineAddress();
        $order = $this->placeOrder($this->checkoutBody('510.00', ['address' => $address]))->assertCreated()->json('data.order');
        $row = DB::table('order_addresses')->where('order_id', DB::table('orders')->where('number', $order['number'])->value('id'))->first();
        $this->assertSame(self::DHAKA_DIVISION, (int) $row->division_id);
        $this->assertSame('Savar', $row->area);

        // Left out altogether.
        $this->addToCart('SHIRT', 1);
        $address = $this->inlineAddress();
        unset($address['division_id']);
        $this->placeOrder($this->checkoutBody('510.00', ['address' => $address]))->assertCreated();

        // A division that does not hold the district is still refused.
        $this->addToCart('SHIRT', 1);
        $this->placeOrder($this->checkoutBody('510.00', ['address' => $this->inlineAddress(self::DHAKA, 1)]))
            ->assertStatus(422)->assertJsonValidationErrors(['address.district_id'], 'error.details');
    }

    public function test_a_required_division_and_hidden_fields(): void
    {
        $this->storeSettings(['checkout_division' => 'required'])->assertOk();
        $this->addToCart('SHIRT', 1);
        $address = $this->inlineAddress();
        unset($address['division_id']);
        $this->placeOrder($this->checkoutBody('510.00', ['address' => $address]))
            ->assertStatus(422)->assertJsonValidationErrors(['address.division_id'], 'error.details');

        // Hidden: whatever is sent is not used; the postcode is dropped.
        $this->storeSettings(['checkout_division' => 'hidden', 'checkout_postcode' => 'hidden'])->assertOk();
        $order = $this->placeOrder($this->checkoutBody('510.00', ['address' => $this->inlineAddress(self::DHAKA, 1)]))->assertCreated()->json('data.order');
        $row = DB::table('order_addresses')->where('order_id', DB::table('orders')->where('number', $order['number'])->value('id'))->first();
        $this->assertSame(self::DHAKA_DIVISION, (int) $row->division_id);
        $this->assertNull($row->postcode);
    }

    public function test_the_landing_page_order_form_follows_the_address_fields(): void
    {
        $shirt = (string) DB::table('product_variants')->where('id', $this->v['SHIRT'])->value('product_id');
        $document = $this->landing($shirt);
        $body = fn (array $address) => [
            'document_id' => $document,
            'element_id' => 'e_order',
            'lines' => [['variant_id' => $this->v['SHIRT'], 'quantity' => 1]],
            'contact' => ['name' => 'Rina Akter', 'phone' => '01712345678'],
            'address' => $address + ['district_id' => self::DHAKA, 'address_line' => 'House 1, Road 2'],
            'shipping_method_id' => $this->methods['inside'],
            'payment_method' => 'cod',
            'expected_total' => '510.00',
        ];
        $direct = fn (array $address) => $this->browse('POST', $this->storeUrl('checkout/direct'), $body($address), ['Idempotency-Key' => (string) Str::uuid()]);

        $this->storeSettings(['checkout_division' => 'required'])->assertOk();
        $direct([])->assertStatus(422)->assertJsonValidationErrors(['address.division_id'], 'error.details');

        // Hidden: a sent division and postcode are not used; the district's division is.
        $this->storeSettings(['checkout_division' => 'hidden', 'checkout_postcode' => 'hidden'])->assertOk();
        $number = $direct(['division_id' => 1, 'postcode' => '1209', 'area' => 'Mirpur'])->assertCreated()->json('data.order.number');
        $row = DB::table('order_addresses')->where('order_id', DB::table('orders')->where('number', $number)->value('id'))->first();
        $this->assertSame(self::DHAKA_DIVISION, (int) $row->division_id);
        $this->assertNull($row->postcode);
        $this->assertSame('Mirpur', $row->area);
    }

    private function landing(string $productId): string
    {
        $this->actingAsUser($this->tenant['admin']);
        $id = $this->postJson(self::DOCS, ['kind' => 'page', 'key' => 'landing:shirt-offer', 'title' => 'Offer'])->assertCreated()->json('data.id');
        $this->putJson(self::DOCS."/{$id}/draft", ['revision' => 0, 'content' => ['schema_version' => 1, 'sections' => [[
            'id' => 's_main', 'type' => 'section',
            'columns' => [['id' => 'c_main', 'width' => ['base' => 100], 'elements' => [[
                'id' => 'e_order', 'type' => 'order_form', 'props' => [
                    'product_id' => $productId,
                    'title' => 'Order now',
                    'quantity' => ['default' => 1, 'max' => 3],
                    'fields' => ['email' => 'optional', 'note' => 'optional'],
                    'payment' => 'cod_only',
                    'button_label' => 'Confirm order',
                    'success_message' => 'Thank you!',
                ],
            ]]]],
        ]]]])->assertOk();
        $this->postJson(self::DOCS."/{$id}/publish")->assertOk();
        $this->asVisitor();

        return $id;
    }
}
