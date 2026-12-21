<?php

namespace App\Modules\Loyalty\Tests\Feature;

use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Module audit 6 (docs/audit/modules/customers-loyalty-audit.md): CL-01 a retried points
 * adjustment is booked once; CL-02 a manual deduction cannot take more than the balance.
 */
class LoyaltyAuditFixesTest extends TestCase
{
    use InteractsWithSales, InteractsWithTenancy, RefreshDatabase;

    public function test_a_retried_adjustment_is_booked_once(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $rina = $this->customer($org, 'Rina');
        $this->actingAsUser($admin);
        $key = '6c1d2e3f-4a5b-4c6d-8e7f-001122334455';
        $adjust = fn (array $headers = []) => $this->postJson("/api/v1/loyalty/customers/{$rina->id}/adjust", ['points' => 40, 'notes' => 'Welcome bonus'], $headers);

        $adjust(['Idempotency-Key' => $key])->assertCreated()->assertJsonPath('data.balance', 40);
        $adjust(['Idempotency-Key' => $key])->assertCreated()->assertHeader('Idempotent-Replayed', 'true')->assertJsonPath('data.balance', 40);
        $this->assertSame(1, $this->adjustments($rina->id));

        // Without a key it still works (older clients); each call is then its own adjustment.
        $adjust()->assertCreated()->assertJsonPath('data.balance', 80);
        $this->assertSame(2, $this->adjustments($rina->id));
    }

    public function test_a_manual_deduction_cannot_take_more_than_the_balance(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $rina = $this->customer($org, 'Rina');
        $this->actingAsUser($admin);
        $adjust = fn (int $points) => $this->postJson("/api/v1/loyalty/customers/{$rina->id}/adjust", ['points' => $points, 'notes' => 'Correction']);

        $adjust(80)->assertCreated();
        $adjust(-500)->assertStatus(422)
            ->assertJsonPath('error.code', 'INSUFFICIENT_POINTS')
            ->assertJsonPath('error.details.available', 80)
            ->assertJsonPath('error.details.required', 500);
        $this->assertSame(1, $this->adjustments($rina->id), 'the refused deduction left no row');

        // Taking exactly the balance is fine; adding is always fine.
        $adjust(-80)->assertCreated()->assertJsonPath('data.balance', 0);
        $adjust(-1)->assertStatus(422)->assertJsonPath('error.details.available', 0);
        $adjust(5)->assertCreated()->assertJsonPath('data.balance', 5);
    }

    private function adjustments(string $customerId): int
    {
        return \DB::table('loyalty_transactions')->where('customer_id', $customerId)->where('type', 'adjustment')->count();
    }
}
