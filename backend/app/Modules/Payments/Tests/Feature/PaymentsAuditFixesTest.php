<?php

namespace App\Modules\Payments\Tests\Feature;

use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Module audit 7 (docs/audit/modules/payments-expenses-audit.md), PE-01: the session report lists
 * methods in PaymentMethod order and sources in SOURCE_LABELS order, whatever order the rows
 * were written in, so the X/Z report never reshuffles.
 */
class PaymentsAuditFixesTest extends TestCase
{
    use InteractsWithSales, InteractsWithTenancy, RefreshDatabase;

    public function test_the_session_report_has_a_fixed_order(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $soap = $this->sellable($org, 'Soap', '100.00');
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $this->stockUp($store, $soap, '10');

        // Written out of display order: cash out, then cash in, then a card + cash sale.
        $this->checkout($this->cart($store, [[$soap, '1']], [['cash', '100']]))->assertCreated();
        $session = $this->getJson('/api/v1/register-sessions/current')->assertOk()->json('data.id');
        $move = fn (string $direction, string $amount) => $this->postJson("/api/v1/register-sessions/{$session}/cash-movements", ['direction' => $direction, 'amount' => $amount, 'reason' => 'Probe'], ['Idempotency-Key' => (string) Str::uuid()])->assertOk();
        $move('out', '40');
        $move('in', '200');
        $this->checkout($this->cart($store, [[$soap, '2']], [['card', '150', ['reference' => 'VISA 1']], ['cash', '50']]))->assertCreated();

        $report = $this->getJson("/api/v1/register-sessions/{$session}")->assertOk()->json('data');

        $this->assertSame(['cash', 'card'], array_column($report['by_method'], 'method'));
        $this->assertSame(['sale', 'cash_in', 'cash_out'], array_column($report['by_source'], 'source_type'));
        $this->assertSame(['Sales', 'Cash in', 'Cash out'], array_column($report['by_source'], 'label'));
        // Amounts are unchanged by the ordering: sales took 300 in (cash 150, card 150).
        $this->assertSame('300.00', $report['by_source'][0]['in']);
    }
}
