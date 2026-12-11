<?php

namespace App\Modules\Accounting\Tests\Feature;

use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * TM1: cash totals rounded to the taka at the till, and bank transfer / cheque tenders.
 */
class CashRoundingAndBankTendersTest extends TestCase
{
    use InteractsWithSales, InteractsWithTenancy, ReadsJournals, RefreshDatabase;

    public function test_a_cash_sale_is_rounded_to_the_shop_increment_and_the_difference_is_posted(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $soap = $this->sellable($org, 'Soap', '33.33');
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $this->stockUp($store, $soap, '20', '10.00');

        // Nothing is rounded until the shop says so.
        $this->checkout($this->cart($store, [[$soap, '3']], [['cash', '100']]))->assertCreated()
            ->assertJsonPath('data.total', '99.99')->assertJsonPath('data.rounding_total', '0.00')->assertJsonPath('data.change_total', '0.01');

        $this->patchJson('/api/v1/organization', ['settings' => ['cash_rounding' => '0.25']])->assertStatus(422);
        $this->patchJson('/api/v1/organization', ['settings' => ['cash_rounding' => '1.00']])->assertOk()->assertJsonPath('data.settings.cash_rounding', '1.00');
        $this->postJson('/api/v1/pos/price', $this->cart($store, [[$soap, '3']]))->assertOk()->assertJsonPath('data.cash_rounding', '1.00');

        // 99.99 in cash → 100.00: the customer pays 0.01 more; the till keeps the invoice total.
        $up = $this->checkout($this->cart($store, [[$soap, '3']], [['cash', '100']]))->assertCreated()
            ->assertJsonPath('data.total', '99.99')
            ->assertJsonPath('data.rounding_total', '0.01')
            ->assertJsonPath('data.paid_total', '100.00')
            ->assertJsonPath('data.change_total', '0.00')
            ->assertJsonPath('data.due_total', '0.00')
            ->json('data');
        $this->assertSame([
            'dr cash 100.00',
            'cr rounding 0.01',
            'cr sales 99.99',
            'dr cogs 30.00',
            'cr inventory 30.00',
        ], $this->journalLines('sale', $up['id'], branchId: $branch->id));

        // 2 × 33.33 = 66.66 → 67.00 with 50 by card: only the cash part (16.66 → 17.00) is rounded.
        $split = $this->checkout($this->cart($store, [[$soap, '2']], [['card', '50'], ['cash', '20']]))->assertCreated()
            ->assertJsonPath('data.rounding_total', '0.34')->assertJsonPath('data.change_total', '3.00')->json('data');
        $this->assertSame(['dr card 50.00', 'dr cash 17.00', 'cr rounding 0.34', 'cr sales 66.66', 'dr cogs 20.00', 'cr inventory 20.00'], $this->journalLines('sale', $split['id'], branchId: $branch->id));

        // 4 × 33.33 = 133.32 → 133.00: 0.32 given away is an expense.
        $down = $this->checkout($this->cart($store, [[$soap, '4']], [['cash', '133']]))->assertCreated()
            ->assertJsonPath('data.rounding_total', '-0.32')->assertJsonPath('data.paid_total', '133.00')->assertJsonPath('data.change_total', '0.00')->json('data');
        $this->assertSame(['dr cash 133.00', 'dr rounding 0.32', 'cr sales 133.32', 'dr cogs 40.00', 'cr inventory 40.00'], $this->journalLines('sale', $down['id'], branchId: $branch->id));

        // Card only, or a sale left partly due, is never rounded.
        $this->checkout($this->cart($store, [[$soap, '3']], [['card', '99.99']]))->assertCreated()->assertJsonPath('data.rounding_total', '0.00');
        $customer = $this->customer($org, 'Rahim', '1000');
        $this->checkout($this->cart($store, [[$soap, '3']], [['cash', '20']], ['customer_id' => $customer->id]))->assertCreated()
            ->assertJsonPath('data.rounding_total', '0.00')->assertJsonPath('data.due_total', '79.99');

        $books = $this->books($org);
        $this->assertSame($books['debit'], $books['credit']);
    }

    public function test_bank_transfer_and_cheque_tenders_need_a_reference_and_post_to_the_bank(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $soap = $this->sellable($org, 'Soap', '100.00');
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $this->stockUp($store, $soap, '20', '10.00');

        $this->checkout($this->cart($store, [[$soap, '1']], [['cheque', '100']]))->assertStatus(422)
            ->assertJsonValidationErrors(['payments.0.reference'], 'error.details');
        $this->checkout($this->cart($store, [[$soap, '1']], [['bank_transfer', '100']]))->assertStatus(422)
            ->assertJsonValidationErrors(['payments.0.reference'], 'error.details');
        // Neither can be over-tendered.
        $this->checkout($this->cart($store, [[$soap, '1']], [['cheque', '120', ['reference' => 'CHQ 4471']]]))->assertStatus(422)
            ->assertJsonPath('error.code', 'NON_CASH_OVERPAYMENT');

        $sale = $this->checkout($this->cart($store, [[$soap, '3']], [['cheque', '100', ['reference' => 'CHQ 4471']], ['bank_transfer', '150', ['reference' => 'TRX-9']], ['cash', '50']]))
            ->assertCreated()
            ->assertJsonPath('data.payments.0.method', 'cheque')
            ->assertJsonPath('data.payments.0.method_label', 'Cheque')
            ->assertJsonPath('data.payments.0.reference', 'CHQ 4471')
            ->assertJsonPath('data.payments.1.method', 'bank_transfer')
            ->assertJsonPath('data.payments.1.reference', 'TRX-9')
            ->assertJsonPath('data.due_total', '0.00')
            ->json('data');

        $this->assertSame(['bank_transfer', 'cash', 'cheque'], DB::table('payments')->where('source_id', $sale['id'])->orderBy('method')->pluck('method')->all());
        $this->assertSame('TRX-9', DB::table('payments')->where('source_id', $sale['id'])->where('method', 'bank_transfer')->value('reference'));
        $this->assertSame(['dr bank 150.00', 'dr cash 50.00', 'dr bank 100.00', 'cr sales 300.00', 'dr cogs 30.00', 'cr inventory 30.00'], $this->journalLines('sale', $sale['id'], branchId: $branch->id));

        // Cancelling gives the money back by the same methods and reverses the journal.
        $this->postJson("/api/v1/sales/{$sale['id']}/cancel", ['reason' => 'Wrong items'])->assertOk();
        $this->assertSame(3, DB::table('payments')->where('source_id', $sale['id'])->where('direction', 'out')->count());
        $this->assertNotNull($this->journal('sale_cancellation', $sale['id'], 'reversal'));
    }
}
