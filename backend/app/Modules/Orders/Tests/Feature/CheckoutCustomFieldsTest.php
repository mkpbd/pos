<?php

namespace App\Modules\Orders\Tests\Feature;

use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * CF1: the store's own checkout fields — set in the store settings, offered by the checkout
 * options, answered when placing the order and kept on it with the labels of the time.
 */
class CheckoutCustomFieldsTest extends TestCase
{
    use ActsAsShopper, BuildsCheckout, BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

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

    /**
     * @return list<array<string, mixed>>
     */
    private function fields(): array
    {
        return [
            ['label' => 'Gift message', 'label_bn' => 'উপহার বার্তা', 'type' => 'textarea', 'required' => false],
            ['label' => '<b>Delivery time</b>', 'type' => 'select', 'required' => true, 'options' => ['Morning', 'Evening', 'Morning', ' ']],
            ['label' => 'Birthday', 'type' => 'date'],
            ['label' => 'Floor', 'type' => 'number', 'options' => ['ignored']],
        ];
    }

    public function test_settings_save_clean_fields_with_stable_keys(): void
    {
        $this->actingAsUser($this->tenant['admin']);
        $this->getJson('/api/v1/storefront/settings')->assertOk()->assertJsonPath('data.checkout_custom_fields', []);

        $saved = $this->patchJson('/api/v1/storefront/settings', ['checkout_custom_fields' => $this->fields()])->assertOk()->json('data.checkout_custom_fields');
        $this->assertCount(4, $saved);
        $this->assertSame('Delivery time', $saved[1]['label']);
        $this->assertSame(['Morning', 'Evening'], $saved[1]['options']);
        $this->assertTrue($saved[1]['required']);
        $this->assertSame([], $saved[3]['options']);
        $this->assertSame('উপহার বার্তা', $saved[0]['label_bn']);
        $this->assertNull($saved[2]['label_bn']);
        foreach ($saved as $field) {
            $this->assertMatchesRegularExpression('/^cf_[a-f0-9]{8}$/', $field['key']);
        }
        $this->assertCount(4, array_unique(array_column($saved, 'key')));

        // A key sent back keeps the field's identity; a removed field is gone.
        $edited = [array_replace($saved[1], ['label' => 'Delivery slot'])];
        $again = $this->patchJson('/api/v1/storefront/settings', ['checkout_custom_fields' => $edited])->assertOk()->json('data.checkout_custom_fields');
        $this->assertSame([$saved[1]['key']], array_column($again, 'key'));
        $this->assertSame('Delivery slot', $again[0]['label']);
        $this->assertStringContainsString('checkout_custom_fields', DB::table('audit_logs')->where('action', 'storefront.settings_updated')->pluck('new_values')->implode(' '));

        // Invalid lists are refused whole.
        $this->patchJson('/api/v1/storefront/settings', ['checkout_custom_fields' => [['label' => 'Size', 'type' => 'select', 'options' => []]]])->assertStatus(422)
            ->assertJsonValidationErrors(['checkout_custom_fields.0.options'], 'error.details');
        $this->patchJson('/api/v1/storefront/settings', ['checkout_custom_fields' => [['label' => '', 'type' => 'colour']]])->assertStatus(422)
            ->assertJsonValidationErrors(['checkout_custom_fields.0.label', 'checkout_custom_fields.0.type'], 'error.details');
        $this->patchJson('/api/v1/storefront/settings', ['checkout_custom_fields' => array_fill(0, 11, ['label' => 'X', 'type' => 'text'])])->assertStatus(422)
            ->assertJsonValidationErrors(['checkout_custom_fields'], 'error.details');
        $this->getJson('/api/v1/storefront/settings')->assertJsonPath('data.checkout_custom_fields.0.label', 'Delivery slot');

        // An empty list removes them.
        $this->patchJson('/api/v1/storefront/settings', ['checkout_custom_fields' => []])->assertOk()->assertJsonPath('data.checkout_custom_fields', []);
    }

    public function test_answers_are_checked_and_kept_on_the_order(): void
    {
        $saved = $this->storeSettings(['checkout_custom_fields' => $this->fields()])->assertOk()->json('data.checkout_custom_fields');
        [$gift, $slot, $birthday, $floor] = array_column($saved, 'key');

        $this->addToCart('SHIRT', 1);
        $offered = $this->browse('GET', $this->storeUrl('checkout/options'))->assertOk()->json('data.custom_fields');
        $this->assertSame($saved, $offered);

        // A required field left empty, and answers that do not fit their type.
        $this->placeOrder($this->checkoutBody('510.00', ['custom_fields' => [$birthday => '2026-02-30', $floor => 'third']]))
            ->assertStatus(422)->assertJsonValidationErrors(["custom_fields.{$slot}", "custom_fields.{$birthday}", "custom_fields.{$floor}"], 'error.details');
        $this->placeOrder($this->checkoutBody('510.00', ['custom_fields' => [$slot => 'Night']]))
            ->assertStatus(422)->assertJsonValidationErrors(["custom_fields.{$slot}"], 'error.details');
        $this->placeOrder($this->checkoutBody('510.00', ['custom_fields' => [$slot => 'Evening', $gift => str_repeat('a', 1001)]]))
            ->assertStatus(422)->assertJsonValidationErrors(["custom_fields.{$gift}"], 'error.details');
        $this->assertSame(0, DB::table('orders')->count());

        $number = $this->placeOrder($this->checkoutBody('510.00', ['custom_fields' => [
            $slot => 'Evening', $gift => ' Happy birthday! ', $floor => '3', $birthday => '', 'unknown' => 'ignored',
        ]]))->assertCreated()->json('data.order.number');
        $stored = json_decode((string) DB::table('orders')->where('number', $number)->value('custom_fields'), true);
        $this->assertEquals([
            ['key' => $gift, 'label' => 'Gift message', 'type' => 'textarea', 'value' => 'Happy birthday!'],
            ['key' => $slot, 'label' => 'Delivery time', 'type' => 'select', 'value' => 'Evening'],
            ['key' => $floor, 'label' => 'Floor', 'type' => 'number', 'value' => '3'],
        ], $stored);

        // Renaming the field later does not change the order; staff see the answers.
        $this->storeSettings(['checkout_custom_fields' => [array_replace($saved[1], ['label' => 'Delivery slot'])]])->assertOk();
        $this->actingAsUser($this->tenant['admin']);
        $id = (string) DB::table('orders')->where('number', $number)->value('id');
        $this->getJson("/api/v1/web-orders/{$id}")->assertOk()
            ->assertJsonPath('data.custom_fields.1', ['label' => 'Delivery time', 'value' => 'Evening'])
            ->assertJsonCount(3, 'data.custom_fields');
    }

    public function test_without_fields_the_checkout_is_unchanged(): void
    {
        $this->addToCart('SHIRT', 1);
        $this->browse('GET', $this->storeUrl('checkout/options'))->assertOk()->assertJsonPath('data.custom_fields', []);
        $number = $this->placeOrder($this->checkoutBody('510.00', ['custom_fields' => ['cf_00000000' => 'x']]))->assertCreated()->json('data.order.number');
        $this->assertNull(DB::table('orders')->where('number', $number)->value('custom_fields'));

        $this->actingAsUser($this->tenant['admin']);
        $id = (string) DB::table('orders')->where('number', $number)->value('id');
        $this->getJson("/api/v1/web-orders/{$id}")->assertOk()->assertJsonPath('data.custom_fields', []);
    }
}
