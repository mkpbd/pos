<?php

namespace App\Modules\Sales\Tests\Feature;

use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * BN4: the store's receipt language (organization settings `receipt_language`, English by default)
 * travels with the sale's receipt block, whatever the cashier's own screen language.
 */
class ReceiptLanguageTest extends TestCase
{
    use InteractsWithSales, InteractsWithTenancy, RefreshDatabase;

    public function test_the_receipt_language_is_a_store_setting_independent_of_the_cashier(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant('Alpha');
        $juice = $this->sellable($org, 'Mango Juice', '15.00');
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $this->stockUp($store, $juice, '10');

        $sale = $this->checkout($this->cart($store, [[$juice, '1']], [['cash', '15']]))->assertCreated()
            ->assertJsonPath('data.receipt.language', 'en')->json('data.id');

        // Only en / bn; other settings are kept.
        $this->patchJson('/api/v1/organization', ['settings' => ['receipt_footer' => 'Thank you!']])->assertOk();
        $this->patchJson('/api/v1/organization', ['settings' => ['receipt_language' => 'fr']])->assertStatus(422)
            ->assertJsonStructure(['error' => ['details' => ['settings.receipt_language']]]);
        $this->patchJson('/api/v1/organization', ['settings' => ['receipt_language' => 'bn']])->assertOk()
            ->assertJsonPath('data.settings.receipt_language', 'bn')->assertJsonPath('data.settings.receipt_footer', 'Thank you!');

        // An English-speaking cashier still prints Bangla receipts.
        $this->getJson("/api/v1/sales/{$sale}")->assertOk()->assertJsonPath('data.receipt.language', 'bn');
    }

    public function test_a_bangla_speaking_cashier_prints_english_receipts_when_the_store_says_so(): void
    {
        // Separate test: within one test the app reuses the route's controller (and its per-request
        // organization lookup) across requests; production builds a fresh one per request.
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant('Alpha');
        $admin->forceFill(['locale' => 'bn'])->save();
        $juice = $this->sellable($org, 'Mango Juice', '15.00');
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $this->stockUp($store, $juice, '10');

        $sale = $this->checkout($this->cart($store, [[$juice, '1']], [['cash', '15']]))->assertCreated()
            ->assertJsonPath('data.receipt.language', 'en')->json('data.id');
        $this->patchJson('/api/v1/organization', ['settings' => ['receipt_language' => 'bn']])->assertOk();
        $this->patchJson('/api/v1/organization', ['settings' => ['receipt_language' => 'en']])->assertOk()
            ->assertJsonPath('data.settings.receipt_language', 'en');
        $this->getJson("/api/v1/sales/{$sale}")->assertOk()->assertJsonPath('data.receipt.language', 'en');
    }
}
