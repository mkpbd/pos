<?php

namespace App\Modules\Inventory\Tests\Feature;

use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Audit follow-up of AP-01: the stock movements list's `from` / `to` are days of the
 * organization's timezone (Asia/Dhaka, UTC+6 by default), not UTC days.
 */
class MovementDayFilterTest extends TestCase
{
    use InteractsWithStock, InteractsWithTenancy, RefreshDatabase;

    /** UTC instants around Dhaka's 22 December: 21 Dec 23:59, 22 Dec 00:00, 22 Dec 23:59:59, 23 Dec 00:00. */
    private const TIMES = ['1.000' => '2026-12-21 17:59:00+00', '2.000' => '2026-12-21 18:00:00+00', '3.000' => '2026-12-22 17:59:59+00', '4.000' => '2026-12-22 18:00:00+00'];

    public function test_movement_days_are_the_organizations_days(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $this->assertSame('Asia/Dhaka', DB::table('organizations')->where('id', $org->id)->value('timezone'));
        $variant = $this->stockedVariant($org);
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);

        // Four movements with balances 1–4, posted at the instants above (the ledger is append-only).
        foreach (array_values(self::TIMES) as $i => $at) {
            $this->travelTo(CarbonImmutable::parse($at));
            $this->adjust($store, $i === 0 ? 'opening' : 'correction', ['variant_id' => $variant->id, 'quantity' => '1', 'unit_cost' => '10.00']);
        }
        $this->travelBack();
        foreach (self::TIMES as $balance => $at) {
            $this->assertSame(1, DB::table('stock_movements')->where('variant_id', $variant->id)->where('balance_after', $balance)->where('created_at', $at)->count());
        }

        $balances = fn (string $query) => collect($this->getJson("/api/v1/inventory/movements?variant_id={$variant->id}&{$query}")->assertOk()->json('data'))
            ->pluck('balance_after')->sort()->values()->all();
        $this->assertSame(['2.000', '3.000'], $balances('from=2026-12-22&to=2026-12-22'));
        $this->assertSame(['2.000', '3.000', '4.000'], $balances('from=2026-12-22'));
        $this->assertSame(['1.000', '2.000', '3.000'], $balances('to=2026-12-22'));

        // The export takes the same filter.
        $this->get("/api/v1/inventory/movements?variant_id={$variant->id}&from=2026-12-22&to=2026-12-22&export=csv")->assertOk()->assertHeader('X-Export-Rows', '2');
    }
}
