<?php

namespace App\Modules\Purchasing\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Purchasing\Infrastructure\Notifications\PurchaseReturnMail;
use App\Modules\Purchasing\Tests\Concerns\BuildsProcurement;
use App\Modules\Shared\Tests\Concerns\ReadsExports;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * SC4b: the debit note of a purchase return (PDF) and e-mailing it to the supplier.
 */
class PurchaseReturnDocumentTest extends TestCase
{
    use BuildsProcurement, ReadsExports, RefreshDatabase;

    /**
     * A receipt of 10 × 20.00 + 15 % VAT (invoice INV-9001, batch NP-1) and a return of 4 units:
     * value 80.00, VAT 12.00, total 92.00.
     *
     * @return array{receipt: array<string, mixed>, return: array<string, mixed>}
     */
    private function returned(Organization $org, string $supplierId, string $store): array
    {
        $napa = $this->stockedVariant($org, 'Napa 500mg', ['track_batches' => true]);
        $receipt = $this->postJson('/api/v1/purchasing/receipts', [
            'supplier_id' => $supplierId, 'store_id' => $store, 'invoice_date' => now()->toDateString(), 'supplier_invoice_number' => 'INV-9001',
            'lines' => [['variant_id' => $napa->id, 'quantity' => '10', 'unit_cost' => '20', 'tax_rate' => '15', 'batch_number' => 'NP-1', 'expires_on' => '2028-01-31']],
        ])->assertCreated()->json('data');
        $return = $this->postJson("/api/v1/purchasing/receipts/{$receipt['id']}/returns", [
            'reason' => 'Damaged in transit', 'notes' => 'Boxes crushed',
            'lines' => [['goods_receipt_line_id' => $receipt['lines'][0]['id'], 'quantity' => '4']],
        ])->assertCreated()->json('data');

        return ['receipt' => $receipt, 'return' => $return];
    }

    public function test_debit_note_shows_parties_bins_receipt_invoice_lines_and_totals(): void
    {
        $pdf = $this->fakePdfRenderer();
        ['admin' => $admin, 'org' => $org, 'store' => $store, 'variant' => $juice] = $this->procurementWorld();
        $org->forceFill(['tax_number' => '000111222-0101', 'address' => '12 Motijheel, Dhaka'])->save();
        $pran = $this->supplier($org, 'Pran', ['tax_number' => '004455667-0202', 'address' => 'Tejgaon, Dhaka']);
        $this->actingAsUser($admin);
        ['receipt' => $receipt, 'return' => $return] = $this->returned($org, $pran->id, $store);
        $this->assertSame('92.00', $return['total']);

        $this->get("/api/v1/purchasing/returns/{$return['id']}/document")->assertOk()
            ->assertHeader('Content-Type', 'application/pdf')
            ->assertHeader('Content-Disposition', 'inline; filename="debit-note-'.$return['number'].'-'.Str::slug($pran->code).'.pdf"');
        $html = $pdf->lastHtml();
        foreach (['Debit note', $return['number'], now('Asia/Dhaka')->format('d M Y'), 'Acme Retail', '12 Motijheel, Dhaka', '000111222-0101',
            'Pran', 'Tejgaon, Dhaka', 'BIN: 004455667-0202', $receipt['number'], 'INV-9001', 'Damaged in transit', 'Boxes crushed',
            'Napa 500mg', 'Batch NP-1', '4 pcs', '20.00', '80.00', '12.00', '92.00', 'Authorised by', 'Received by (supplier)'] as $text) {
            $this->assertStringContainsString($text, $html);
        }
        $this->assertStringContainsString('Page <span class="pageNumber">', $pdf->rendered[0]['footer']);

        // A return without a goods receipt: no receipt or invoice reference.
        $this->postJson('/api/v1/purchasing/receipts', [
            'supplier_id' => $pran->id, 'store_id' => $store, 'invoice_date' => now()->toDateString(),
            'lines' => [['variant_id' => $juice->id, 'quantity' => '2', 'unit_cost' => '10']],
        ])->assertCreated();
        $direct = $this->postJson('/api/v1/purchasing/returns', [
            'supplier_id' => $pran->id, 'store_id' => $store, 'reason' => 'Bought before go-live',
            'lines' => [['variant_id' => $juice->id, 'quantity' => '1', 'unit_cost' => '10']],
        ])->assertCreated()->json('data');
        $this->get("/api/v1/purchasing/returns/{$direct['id']}/document")->assertOk();
        $html = $pdf->lastHtml();
        $this->assertStringContainsString('Bought before go-live', $html);
        $this->assertStringNotContainsString('INV-9001', $html);
        $this->assertStringNotContainsString('Goods receipt', $html);
    }

    public function test_email_queues_the_debit_note_to_the_supplier_and_records_it(): void
    {
        $this->fakePdfRenderer();
        Notification::fake();
        ['admin' => $admin, 'org' => $org, 'store' => $store] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran', ['email' => 'sales@pran.test', 'contact_person' => 'Rahim']);
        $this->actingAsUser($admin);
        ['return' => $return] = $this->returned($org, $pran->id, $store);
        $this->getJson("/api/v1/purchasing/returns/{$return['id']}")->assertJsonPath('data.emailed_at', null)->assertJsonPath('data.emailed_to', null);

        $sent = $this->postJson("/api/v1/purchasing/returns/{$return['id']}/email", ['message' => 'Please credit our account.'])->assertOk()
            ->assertJsonPath('data.emailed_to', 'sales@pran.test')->json('data');
        $this->assertNotNull($sent['emailed_at']);
        Notification::assertSentOnDemandTimes(PurchaseReturnMail::class, 1);
        Notification::assertSentOnDemand(PurchaseReturnMail::class, function (PurchaseReturnMail $mail, array $channels, AnonymousNotifiable $to) use ($return, $pran) {
            $message = $mail->toMail($to);
            $this->assertSame('sales@pran.test', $to->routes['mail']);
            $this->assertStringStartsWith('%PDF', $mail->pdf());
            $this->assertSame('debit-note-'.$return['number'].'-'.Str::slug($pran->code).'.pdf', $message->rawAttachments[0]['name']);
            $this->assertSame('application/pdf', $message->rawAttachments[0]['options']['mime']);
            $this->assertSame("Debit note {$return['number']} — Acme Retail", $message->subject);
            $this->assertSame('Dear Rahim,', $message->greeting);
            $this->assertStringContainsString('BDT 92.00', $message->introLines[0]);
            $this->assertStringContainsString('against your invoice INV-9001', $message->introLines[0]);
            $this->assertSame('Please credit our account.', $message->introLines[1]);

            return true;
        });
        $this->getJson("/api/v1/purchasing/returns/{$return['id']}")->assertJsonPath('data.emailed_to', 'sales@pran.test')
            ->assertJsonPath('data.emailed_at', $sent['emailed_at']);

        // Another address on request; invalid addresses are refused.
        $this->postJson("/api/v1/purchasing/returns/{$return['id']}/email", ['to' => 'accounts@pran.test'])->assertOk()->assertJsonPath('data.emailed_to', 'accounts@pran.test');
        $this->postJson("/api/v1/purchasing/returns/{$return['id']}/email", ['to' => 'not-an-address'])->assertStatus(422)->assertJsonStructure(['error' => ['details' => ['to']]]);
        Notification::assertSentOnDemandTimes(PurchaseReturnMail::class, 2);
        $audit = AuditLog::query()->withoutGlobalScopes()->where('subject_id', $return['id'])->where('action', 'purchase_return.emailed')->orderBy('created_at')->get();
        $this->assertSame(['sales@pran.test', 'accounts@pran.test'], $audit->map(fn (AuditLog $a) => $a->new_values['emailed_to'])->all());
    }

    public function test_a_supplier_without_an_email_needs_an_address(): void
    {
        $this->fakePdfRenderer();
        Notification::fake();
        ['admin' => $admin, 'org' => $org, 'store' => $store] = $this->procurementWorld();
        $mills = $this->supplier($org, 'Mills');
        $this->actingAsUser($admin);
        ['return' => $return] = $this->returned($org, $mills->id, $store);

        $this->postJson("/api/v1/purchasing/returns/{$return['id']}/email")->assertStatus(422)
            ->assertJsonPath('error.details.to.0', 'Mills has no e-mail address; enter one.');
        Notification::assertNothingSent();
        $this->getJson("/api/v1/purchasing/returns/{$return['id']}")->assertJsonPath('data.emailed_at', null);

        $this->postJson("/api/v1/purchasing/returns/{$return['id']}/email", ['to' => 'returns@mills.test'])->assertOk();
        Notification::assertSentOnDemandTimes(PurchaseReturnMail::class, 1);
    }

    public function test_missing_chrome_stops_the_email(): void
    {
        Notification::fake();
        ['admin' => $admin, 'org' => $org, 'store' => $store] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran', ['email' => 'sales@pran.test']);
        $this->actingAsUser($admin);
        ['return' => $return] = $this->returned($org, $pran->id, $store);
        config(['pdf.chrome_path' => base_path('missing/chrome.exe')]);

        $this->getJson("/api/v1/purchasing/returns/{$return['id']}/document")->assertStatus(503)->assertJsonPath('error.code', 'PDF_UNAVAILABLE');
        $this->postJson("/api/v1/purchasing/returns/{$return['id']}/email")->assertStatus(503)->assertJsonPath('error.code', 'PDF_UNAVAILABLE');
        Notification::assertNothingSent();
        $this->getJson("/api/v1/purchasing/returns/{$return['id']}")->assertJsonPath('data.emailed_at', null);
    }

    public function test_permissions_branch_scoping_and_isolation(): void
    {
        $this->fakePdfRenderer();
        Notification::fake();
        ['admin' => $admin, 'org' => $org, 'branch' => $main, 'store' => $store] = $this->procurementWorld();
        $pran = $this->supplier($org, 'Pran', ['email' => 'sales@pran.test']);
        $this->actingAsUser($admin);
        ['return' => $return] = $this->returned($org, $pran->id, $store);
        $north = $this->createBranch($org, 'NORTH');
        $northManager = $this->createUserWithRole($org, SystemRole::BranchManager, [$north->id]);
        $accountant = $this->createUserWithRole($org, SystemRole::Accountant, [$main->id]);
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$main->id]);
        $buyer = $this->createUserWithRole($org, SystemRole::InventoryManager, [$main->id]);
        ['admin' => $foreign] = $this->provisionTenant('Other Co');

        // Viewing the debit note needs purchases.view; e-mailing it needs purchases.return.
        $this->actingAsUser($accountant)->get("/api/v1/purchasing/returns/{$return['id']}/document")->assertOk();
        $this->postJson("/api/v1/purchasing/returns/{$return['id']}/email")->assertForbidden();
        $this->actingAsUser($cashier)->get("/api/v1/purchasing/returns/{$return['id']}/document")->assertForbidden();
        $this->postJson("/api/v1/purchasing/returns/{$return['id']}/email")->assertForbidden();

        foreach ([$northManager, $foreign] as $outsider) {
            $this->actingAsUser($outsider)->get("/api/v1/purchasing/returns/{$return['id']}/document")->assertNotFound();
            $this->postJson("/api/v1/purchasing/returns/{$return['id']}/email")->assertNotFound();
        }
        Notification::assertNothingSent();

        $this->actingAsUser($buyer)->postJson("/api/v1/purchasing/returns/{$return['id']}/email")->assertOk();
        Notification::assertSentOnDemandTimes(PurchaseReturnMail::class, 1);
    }
}
