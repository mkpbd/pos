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
 * CF2: the delivery note switched off, and the store's names for the standard checkout fields.
 */
class CheckoutFormSettingsTest extends TestCase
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

    public function test_settings_keep_clean_names_and_the_note_mode(): void
    {
        $this->actingAsUser($this->tenant['admin']);
        $this->getJson('/api/v1/storefront/settings')->assertOk()
            ->assertJsonPath('data.checkout_notes', 'optional')
            ->assertJsonPath('data.checkout_field_labels', []);

        $this->patchJson('/api/v1/storefront/settings', [
            'checkout_notes' => 'hidden',
            'checkout_field_labels' => ['name' => ['en' => ' <b>Your name</b> ', 'bn' => 'আপনার নাম'], 'address_line' => ['en' => 'House & road', 'bn' => ''], 'postcode' => ['en' => '']],
        ])->assertOk()
            ->assertJsonPath('data.checkout_notes', 'hidden')
            ->assertJsonPath('data.checkout_field_labels', ['name' => ['en' => 'Your name', 'bn' => 'আপনার নাম'], 'address_line' => ['en' => 'House & road']]);
        $this->assertStringContainsString('checkout_field_labels', DB::table('audit_logs')->where('action', 'storefront.settings_updated')->pluck('new_values')->implode(' '));

        $this->patchJson('/api/v1/storefront/settings', ['checkout_notes' => 'off', 'checkout_field_labels' => ['colour' => ['en' => 'X'], 'name' => ['fr' => 'Nom'], 'phone' => ['en' => str_repeat('a', 61)]]])
            ->assertStatus(422)->assertJsonValidationErrors(['checkout_notes', 'checkout_field_labels', 'checkout_field_labels.name', 'checkout_field_labels.phone.en'], 'error.details');

        // Empty names bring the standard ones back.
        $this->patchJson('/api/v1/storefront/settings', ['checkout_field_labels' => ['name' => ['en' => '']]])->assertOk()
            ->assertJsonPath('data.checkout_field_labels', []);
        $this->assertNull(DB::table('storefront_settings')->value('checkout_field_labels'));
    }

    public function test_the_checkout_offers_them_and_drops_a_hidden_note(): void
    {
        $this->storeSettings(['checkout_notes' => 'hidden', 'checkout_field_labels' => ['district' => ['en' => 'Zila']]])->assertOk();
        $this->addToCart('SHIRT', 1);
        $this->browse('GET', $this->storeUrl('checkout/options'))->assertOk()
            ->assertJsonPath('data.notes_field', 'hidden')
            ->assertJsonPath('data.field_labels', ['district' => ['en' => 'Zila']]);

        $number = $this->placeOrder($this->checkoutBody('510.00', ['notes' => 'Call first']))->assertCreated()->json('data.order.number');
        $this->assertNull(DB::table('orders')->where('number', $number)->value('notes'));

        // Asked again: the note is kept.
        $this->storeSettings(['checkout_notes' => 'optional'])->assertOk();
        $this->addToCart('SHIRT', 1);
        $number = $this->placeOrder($this->checkoutBody('510.00', ['notes' => 'Call first']))->assertCreated()->json('data.order.number');
        $this->assertSame('Call first', DB::table('orders')->where('number', $number)->value('notes'));
    }
}
