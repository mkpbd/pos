<?php

namespace App\Modules\Purchasing\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Purchasing\Infrastructure\Notifications\PurchaseOrderReminderMail;
use App\Modules\Purchasing\Tests\Concerns\BuildsProcurement;
use App\Modules\Shared\Tests\Concerns\ReadsExports;
use App\Modules\Users\Domain\Roles\SystemRole;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * SC5: late deliveries — the expected deliveries list, changing the expected date (the original
 * kept for supplier performance), follow-ups and reminder e-mails (organization timezone Asia/Dhaka).
 */
class ExpectedDeliveriesTest extends TestCase
{
    use BuildsProcurement, ReadsExports, RefreshDatabase;

    /**
     * @param  array<string, mixed>  $extra
     * @return array<string, mixed>
     */
    private function placed(string $supplierId, string $store, string $variantId, ?string $expected, string $quantity = '10', string $cost = '10', string $tax = '0', array $extra = []): array
    {
        $order = $this->postJson('/api/v1/purchasing/orders', $extra + [
            'supplier_id' => $supplierId, 'store_id' => $store, 'order_date' => '2026-11-01', 'expected_date' => $expected,
            'lines' => [['variant_id' => $variantId, 'quantity' => $quantity, 'unit_cost' => $cost, 'tax_rate' => $tax]],
        ])->assertCreated()->json('data');
        $this->postJson("/api/v1/purchasing/orders/{$order['id']}/place")->assertOk();

        return $order;
    }

    /**
     * @param  array<string, mixed>  $order
     */
    private function receive(array $order, string $supplierId, string $store, string $variantId, string $date, string $quantity, string $cost = '10', string $tax = '0'): void
    {
        $this->postJson('/api/v1/purchasing/receipts', [
            'supplier_id' => $supplierId, 'store_id' => $store, 'invoice_date' => $date, 'purchase_order_id' => $order['id'],
            'lines' => [['variant_id' => $variantId, 'quantity' => $quantity, 'unit_cost' => $cost, 'tax_rate' => $tax, 'purchase_order_line_id' => $order['lines'][0]['id']]],
        ])->assertCreated();
    }

    /**
     * @return list<string>
     */
    private function numbers(string $query): array
    {
        return array_column($this->getJson('/api/v1/purchasing/expected-deliveries'.$query)->assertOk()->json('data'), 'number');
    }

    public function test_views_filters_open_figures_and_export(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-11-20 04:00:00', 'UTC')); // 10:00 in Dhaka
        ['admin' => $admin, 'org' => $org, 'branch' => $main, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $mills = $this->supplier($org, 'Mills');
        $north = $this->createBranch($org, 'NORTH');
        $northStore = $this->inTenant($org, fn () => DB::table('stores')->where('branch_id', $north->id)->value('id'));
        $this->actingAsUser($admin);

        $late = $this->placed($pran->id, $store, $juice->id, '2026-11-15', '10', '10', '15');
        $this->receive($late, $pran->id, $store, $juice->id, '2026-11-16', '4', '10', '15');
        $today = $this->placed($pran->id, $store, $juice->id, '2026-11-20', '5', '20');
        $soon = $this->placed($mills->id, $store, $juice->id, '2026-11-26');
        $later = $this->placed($pran->id, $store, $juice->id, '2026-11-27');
        $undated = $this->placed($pran->id, $store, $juice->id, null);
        $northLate = $this->placed($pran->id, $northStore, $juice->id, '2026-11-18');
        $this->postJson('/api/v1/purchasing/orders', [
            'supplier_id' => $pran->id, 'store_id' => $store, 'order_date' => '2026-11-01', 'expected_date' => '2026-11-02',
            'lines' => [['variant_id' => $juice->id, 'quantity' => '1', 'unit_cost' => '10']],
        ])->assertCreated(); // a draft is not expected
        $done = $this->placed($pran->id, $store, $juice->id, '2026-11-10', '2');
        $this->receive($done, $pran->id, $store, $juice->id, '2026-11-12', '2');

        $this->assertSame([$late['number'], $northLate['number']], $this->numbers('?view=overdue'));
        $this->assertSame([$today['number']], $this->numbers('?view=today'));
        $this->assertSame([$today['number'], $soon['number']], $this->numbers('?view=this_week'));
        $this->assertSame([$late['number'], $northLate['number'], $today['number'], $soon['number'], $later['number'], $undated['number']], $this->numbers(''));
        $this->assertSame([$soon['number']], $this->numbers("?supplier_id={$mills->id}"));
        $this->assertSame([$late['number']], $this->numbers("?view=overdue&branch_id={$main->id}"));
        $this->assertSame([$today['number']], $this->numbers('?search='.urlencode($today['number'])));
        $this->getJson('/api/v1/purchasing/expected-deliveries?view=late')->assertUnprocessable();

        $rows = collect($this->getJson('/api/v1/purchasing/expected-deliveries?per_page=2')->assertOk()
            ->assertJsonPath('meta.pagination.total', 6)->assertJsonPath('meta.today', '2026-11-20')->json('data'))->keyBy('number');
        $row = $rows[$late['number']];
        $this->assertSame(['partially_received', '2026-11-15', null, 5, 1, '6.000', '69.00', 0, null], [
            $row['status'], $row['expected_date'], $row['original_expected_date'], $row['days_late'], $row['open_lines'],
            $row['open_quantity'], $row['open_value'], $row['reminder_count'], $row['last_follow_up'],
        ]);
        $this->assertSame(['Pran', $main->code], [$row['supplier']['name'], $row['branch']['code']]);
        $this->assertSame(2, $rows[$northLate['number']]['days_late']);
        $todayRow = collect($this->getJson('/api/v1/purchasing/expected-deliveries?view=today')->json('data'))->sole();
        $this->assertSame([0, '5.000', '100.00'], [$todayRow['days_late'], $todayRow['open_quantity'], $todayRow['open_value']]);
        $this->assertNull(collect($this->getJson('/api/v1/purchasing/expected-deliveries')->json('data'))->firstWhere('number', $undated['number'])['days_late']);

        $csv = $this->csvRows($this->get('/api/v1/purchasing/expected-deliveries?view=overdue&export=csv')->assertOk());
        $this->assertSame(['Order', 'Supplier', 'Branch'], array_slice($csv[0], 0, 3));
        $this->assertCount(3, $csv);
        $this->assertSame([$late['number'], 'Pran'], array_slice($csv[1], 0, 2));
    }

    public function test_changing_the_expected_date_keeps_the_original_and_its_history(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-11-20 04:00:00', 'UTC'));
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);
        $order = $this->placed($pran->id, $store, $juice->id, '2026-11-15');

        $this->patchJson("/api/v1/purchasing/orders/{$order['id']}/expected-date", ['expected_date' => '2026-11-25'])->assertUnprocessable()
            ->assertJsonStructure(['error' => ['details' => ['reason']]]);
        $this->patchJson("/api/v1/purchasing/orders/{$order['id']}/expected-date", ['expected_date' => '2026-10-30', 'reason' => 'x'])->assertUnprocessable()
            ->assertJsonStructure(['error' => ['details' => ['expected_date']]]);
        $this->patchJson("/api/v1/purchasing/orders/{$order['id']}/expected-date", ['expected_date' => '2026-11-15', 'reason' => 'x'])->assertUnprocessable();

        $this->patchJson("/api/v1/purchasing/orders/{$order['id']}/expected-date", ['expected_date' => '2026-11-25', 'reason' => 'Supplier short of stock'])->assertOk()
            ->assertJsonPath('data.expected_date', '2026-11-25')->assertJsonPath('data.original_expected_date', '2026-11-15')
            ->assertJsonPath('data.expected_date_history.0.from_date', '2026-11-15')->assertJsonPath('data.expected_date_history.0.to_date', '2026-11-25')
            ->assertJsonPath('data.expected_date_history.0.reason', 'Supplier short of stock')
            ->assertJsonPath('data.expected_date_history.0.by.name', $admin->name);
        $this->patchJson("/api/v1/purchasing/orders/{$order['id']}/expected-date", ['expected_date' => '2026-11-28', 'reason' => 'Truck strike'])->assertOk();

        $detail = $this->getJson("/api/v1/purchasing/orders/{$order['id']}")->assertOk()
            ->assertJsonPath('data.expected_date', '2026-11-28')->assertJsonPath('data.original_expected_date', '2026-11-15')->json('data.delivery_tracking');
        $this->assertSame([['2026-11-15', '2026-11-25'], ['2026-11-25', '2026-11-28']], array_map(fn (array $c) => [$c['from_date'], $c['to_date']], $detail['expected_date_history']));
        $this->assertSame('2026-11-15', $detail['original_expected_date']);
        $this->assertSame([], $this->numbers('?view=overdue'));
        $row = collect($this->getJson('/api/v1/purchasing/expected-deliveries')->json('data'))->sole();
        $this->assertSame(['2026-11-28', '2026-11-15', 0], [$row['expected_date'], $row['original_expected_date'], $row['days_late']]);

        $audit = AuditLog::query()->withoutGlobalScopes()->where('subject_id', $order['id'])->where('action', 'purchase_order.expected_date_changed')->orderBy('created_at')->get();
        $this->assertSame([['2026-11-15', '2026-11-25', 'Supplier short of stock'], ['2026-11-25', '2026-11-28', 'Truck strike']],
            $audit->map(fn (AuditLog $a) => [$a->old_values['expected_date'], $a->new_values['expected_date'], $a->new_values['reason']])->all());

        // A received order is no longer expected.
        $this->receive($order, $pran->id, $store, $juice->id, '2026-11-20', '10');
        $this->patchJson("/api/v1/purchasing/orders/{$order['id']}/expected-date", ['expected_date' => '2026-11-29', 'reason' => 'x'])->assertUnprocessable()
            ->assertJsonPath('error.code', 'PURCHASE_ORDER_NOT_OPEN')->assertJsonPath('error.details.status', 'received');
    }

    public function test_on_time_is_measured_against_the_original_expected_date(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-11-20 04:00:00', 'UTC'));
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran');
        $this->actingAsUser($admin);
        $moved = $this->placed($pran->id, $store, $juice->id, '2026-11-10');
        $this->patchJson("/api/v1/purchasing/orders/{$moved['id']}/expected-date", ['expected_date' => '2026-11-18', 'reason' => 'Rescheduled'])->assertOk();
        $this->receive($moved, $pran->id, $store, $juice->id, '2026-11-15', '10');   // before the new date, after the promise
        $kept = $this->placed($pran->id, $store, $juice->id, '2026-11-19');
        $this->receive($kept, $pran->id, $store, $juice->id, '2026-11-15', '10');

        $data = $this->getJson("/api/v1/purchasing/suppliers/{$pran->id}/performance?date_from=2026-11-01&date_to=2026-11-20")->assertOk()->json('data');
        $this->assertSame(['50.00', 2], [$data['metrics']['on_time_rate'], $data['metrics']['on_time_orders']]);
        $problem = collect($data['problem_deliveries'])->sole();
        $this->assertSame([$moved['number'], '2026-11-10', 5, true], [$problem['purchase_order']['number'], $problem['expected_date'], $problem['days_late'], $problem['is_late']]);
    }

    public function test_follow_ups_and_reminder_emails(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-11-20 04:00:00', 'UTC'));
        $this->fakePdfRenderer();
        Notification::fake();
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran', ['email' => 'sales@pran.test', 'contact_person' => 'Rahim']);
        $mills = $this->supplier($org, 'Mills');
        $this->actingAsUser($admin);
        $order = $this->placed($pran->id, $store, $juice->id, '2026-11-15');

        $this->postJson("/api/v1/purchasing/orders/{$order['id']}/follow-ups", ['note' => 'Called', 'next_follow_up_on' => '2026-11-19'])->assertUnprocessable()
            ->assertJsonStructure(['error' => ['details' => ['next_follow_up_on']]]);
        $this->postJson("/api/v1/purchasing/orders/{$order['id']}/follow-ups", ['note' => ''])->assertUnprocessable();
        $this->postJson("/api/v1/purchasing/orders/{$order['id']}/follow-ups", ['note' => 'Called Rahim, truck on Monday', 'next_follow_up_on' => '2026-11-23'])->assertCreated()
            ->assertJsonPath('data.follow_ups.0.kind', 'note')->assertJsonPath('data.follow_ups.0.next_follow_up_on', '2026-11-23')
            ->assertJsonPath('data.follow_ups.0.by.name', $admin->name)->assertJsonPath('data.reminder_count', 0);
        $row = collect($this->getJson('/api/v1/purchasing/expected-deliveries?view=overdue')->json('data'))->sole();
        $this->assertSame(['Called Rahim, truck on Monday', $admin->name, '2026-11-23'], [$row['last_follow_up']['note'], $row['last_follow_up']['by']['name'], $row['next_follow_up_on']]);

        // Reminder: the PO PDF to the supplier, recorded as a follow-up, once a day.
        $this->postJson("/api/v1/purchasing/orders/{$order['id']}/remind", ['message' => 'Please confirm the new date.'])->assertOk()
            ->assertJsonPath('data.follow_ups.0.kind', 'reminder')->assertJsonPath('data.follow_ups.0.note', 'Reminder e-mailed to sales@pran.test.')
            ->assertJsonPath('data.reminder_count', 1);
        Notification::assertSentOnDemandTimes(PurchaseOrderReminderMail::class, 1);
        Notification::assertSentOnDemand(PurchaseOrderReminderMail::class, function (PurchaseOrderReminderMail $mail, array $channels, AnonymousNotifiable $to) use ($order, $pran) {
            $message = $mail->toMail($to);
            $this->assertSame('sales@pran.test', $to->routes['mail']);
            $this->assertSame("Reminder: purchase order {$order['number']} was due on 15 Nov 2026", $message->subject);
            $this->assertSame('Dear Rahim,', $message->greeting);
            $this->assertContains('Please confirm the new date.', $message->introLines);
            $this->assertStringStartsWith('%PDF', $mail->pdf());
            $this->assertSame($order['number'].'-'.Str::slug($pran->code).'.pdf', $message->rawAttachments[0]['name']);

            return true;
        });
        $this->postJson("/api/v1/purchasing/orders/{$order['id']}/remind", ['to' => 'boss@pran.test'])->assertStatus(429)
            ->assertJsonPath('error.code', 'REMINDER_ALREADY_SENT');
        Notification::assertSentOnDemandTimes(PurchaseOrderReminderMail::class, 1);
        $this->assertSame(1, $this->getJson('/api/v1/purchasing/expected-deliveries?view=overdue')->json('data.0.reminder_count'));

        // The next local day (00:30 in Dhaka) another one may go.
        $this->travelTo(CarbonImmutable::parse('2026-11-20 18:30:00', 'UTC'));
        $this->postJson("/api/v1/purchasing/orders/{$order['id']}/remind", ['to' => 'boss@pran.test'])->assertOk()
            ->assertJsonPath('data.reminder_count', 2)->assertJsonPath('data.follow_ups.0.note', 'Reminder e-mailed to boss@pran.test.');
        Notification::assertSentOnDemandTimes(PurchaseOrderReminderMail::class, 2);
        $this->assertSame(2, AuditLog::query()->withoutGlobalScopes()->where('subject_id', $order['id'])->where('action', 'purchase_order.reminder_emailed')->count());
        $detail = $this->getJson("/api/v1/purchasing/orders/{$order['id']}")->json('data.delivery_tracking');
        $this->assertSame(['reminder', 'reminder', 'note'], array_column($detail['follow_ups'], 'kind'));
        $this->assertSame(2, $detail['reminder_count']);

        // A supplier without an address needs one; a draft is not chased.
        $millsOrder = $this->placed($mills->id, $store, $juice->id, '2026-11-15');
        $this->postJson("/api/v1/purchasing/orders/{$millsOrder['id']}/remind")->assertUnprocessable()
            ->assertJsonPath('error.details.to.0', 'Mills has no e-mail address; enter one.');
        $draft = $this->draftOrder($pran->id, $store, [['variant_id' => $juice->id, 'quantity' => '1', 'unit_cost' => '10']]);
        $this->postJson("/api/v1/purchasing/orders/{$draft['id']}/follow-ups", ['note' => 'x'])->assertUnprocessable()->assertJsonPath('error.code', 'PURCHASE_ORDER_NOT_OPEN');
        $this->postJson("/api/v1/purchasing/orders/{$draft['id']}/remind")->assertUnprocessable()->assertJsonPath('error.code', 'PURCHASE_ORDER_NOT_OPEN');
        Notification::assertSentOnDemandTimes(PurchaseOrderReminderMail::class, 2);
    }

    public function test_permissions_branch_scope_and_tenant_isolation(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-11-20 04:00:00', 'UTC'));
        $this->fakePdfRenderer();
        Notification::fake();
        ['admin' => $admin, 'org' => $org, 'branch' => $main, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran', ['email' => 'sales@pran.test']);
        $this->actingAsUser($admin);
        $order = $this->placed($pran->id, $store, $juice->id, '2026-11-15');
        $north = $this->createBranch($org, 'NORTH');
        $northManager = $this->createUserWithRole($org, SystemRole::BranchManager, [$north->id]);
        $accountant = $this->createUserWithRole($org, SystemRole::Accountant, [$main->id]);
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$main->id]);
        $buyer = $this->createUserWithRole($org, SystemRole::InventoryManager, [$main->id]);
        ['admin' => $foreign] = $this->provisionTenant('Other Co');
        $change = ['expected_date' => '2026-11-25', 'reason' => 'Late'];

        // View only: the list, not the actions.
        $this->actingAsUser($accountant);
        $this->assertSame([$order['number']], $this->numbers(''));
        $this->patchJson("/api/v1/purchasing/orders/{$order['id']}/expected-date", $change)->assertForbidden();
        $this->postJson("/api/v1/purchasing/orders/{$order['id']}/follow-ups", ['note' => 'x'])->assertForbidden();
        $this->postJson("/api/v1/purchasing/orders/{$order['id']}/remind")->assertForbidden();

        $this->actingAsUser($cashier)->getJson('/api/v1/purchasing/expected-deliveries')->assertForbidden();

        // Other branch and other organization: nothing listed, the order is not found.
        foreach ([$northManager, $foreign] as $outsider) {
            $this->actingAsUser($outsider);
            $this->assertSame([], $this->numbers(''));
            $this->assertSame([], $this->numbers("?branch_id={$main->id}"));
            $this->patchJson("/api/v1/purchasing/orders/{$order['id']}/expected-date", $change)->assertNotFound();
            $this->postJson("/api/v1/purchasing/orders/{$order['id']}/follow-ups", ['note' => 'x'])->assertNotFound();
            $this->postJson("/api/v1/purchasing/orders/{$order['id']}/remind")->assertNotFound();
        }
        Notification::assertNothingSent();

        // An inventory manager of the branch manages purchases.
        $this->actingAsUser($buyer);
        $this->patchJson("/api/v1/purchasing/orders/{$order['id']}/expected-date", $change)->assertOk();
        $this->postJson("/api/v1/purchasing/orders/{$order['id']}/follow-ups", ['note' => 'Chased'])->assertCreated();
        $this->postJson("/api/v1/purchasing/orders/{$order['id']}/remind")->assertOk();
        $this->assertSame(2, DB::table('purchase_order_follow_ups')->where('purchase_order_id', $order['id'])->count());
    }
}
