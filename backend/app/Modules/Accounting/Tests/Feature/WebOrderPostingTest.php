<?php

namespace App\Modules\Accounting\Tests\Feature;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Application\Posting\PostingRules;
use App\Modules\Accounting\Application\Posting\Rules\CodRemittanceRule;
use App\Modules\Accounting\Application\Posting\Rules\WebOrderPaymentRule;
use App\Modules\Accounting\Application\Posting\Rules\WebOrderRefundRule;
use App\Modules\Accounting\Application\Posting\Rules\WebOrderReturnRule;
use App\Modules\Accounting\Application\Posting\Rules\WebOrderRule;
use App\Modules\Accounting\Application\Services\AutomaticPosting;
use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Application\Actions\OrderWorkflow;
use App\Modules\Orders\Application\Actions\RecordCodRemittance;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Orders\Tests\Concerns\BuildsCustomerOrders;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Shipping\Infrastructure\Models\Courier;
use Illuminate\Database\Query\Builder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use RuntimeException;
use Tests\TestCase;

/**
 * ACC1b §A: the journals of web orders — delivery (web_order), payments (web_order_payment),
 * refunds (web_order_refund), returns (web_order_return) and couriers' COD remittances
 * (cod_remittance). Shop from BuildsCheckout: Juice 120 + VAT 15 % (cost 1.00), Pills 100
 * (FEFO batches at 10 then 12), Shirt 450, delivery inside Dhaka 60.
 */
class WebOrderPostingTest extends TestCase
{
    use ActsAsShopper, BuildsCheckout, BuildsCustomerOrders, BuildsOnlineCatalog, InteractsWithTenancy, ReadsJournals, RefreshDatabase;

    private const TYPES = ['web_order', 'web_order_payment', 'web_order_refund', 'web_order_return', 'cod_remittance'];

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        $this->buildShop();
        $this->postFrom($this->tenant['organization']);
    }

    public function test_each_web_order_document_posts_its_exact_lines_once(): void
    {
        $day = $this->webDay();
        ['customer' => $c, 'branch' => $branch] = $day;

        // A prepaid order: its payment is an advance on receivables, revenue comes on delivery.
        $this->assertSame(['dr bank 336.00', "cr receivables 336.00 customer:{$c}"], $this->journalLines('web_order_payment', $day['entries']['prepaid'], branchId: $branch));
        $this->assertSame([
            "dr receivables 336.00 customer:{$c}", 'cr sales 240.00', 'cr vat_output 36.00', 'cr delivery_income 60.00', 'dr cogs 2.00', 'cr inventory 2.00',
        ], $this->journalLines('web_order', $day['prepaid'], branchId: $branch));
        $this->assertSame($this->today(), substr((string) $this->journal('web_order', $day['prepaid'])->date, 0, 10));

        // Cash on delivery: delivered (cost of the FEFO batches 2 × 10 + 1 × 12), then remitted net of the courier fee.
        $this->assertSame([
            "dr receivables 360.00 customer:{$c}", 'cr sales 300.00', 'cr delivery_income 60.00', 'dr cogs 32.00', 'cr inventory 32.00',
        ], $this->journalLines('web_order', $day['cod'], branchId: $branch));
        $this->assertSame(['dr bank 334.50', 'dr courier_charges 25.50', "cr receivables 360.00 customer:{$c}"], $this->journalLines('cod_remittance', $day['remittance'], branchId: $branch));
        // The remitted COD ledger entry is the remittance's, and the courier fee expense is not posted on its own.
        $this->assertSame(0, $this->journalCount('web_order_payment', $day['entries']['cod']));
        $this->assertSame(0, $this->inTenant($this->tenant['organization'], fn () => app(AutomaticPosting::class)->unposted($this->tenant['organization']->id, 'web_order_payment', '2020-01-01')->count()));
        $this->assertSame(0, DB::table('journals')->where('source_type', 'expense')->count());

        // A COD payment recorded by hand has no money account: suspense. The return posts on refund.
        $this->assertSame(['dr suspense 474.00', "cr receivables 474.00 customer:{$c}"], $this->journalLines('web_order_payment', $day['entries']['returned'], branchId: $branch));
        $this->assertSame([
            "dr receivables 474.00 customer:{$c}", 'cr sales 360.00', 'cr vat_output 54.00', 'cr delivery_income 60.00', 'dr cogs 3.00', 'cr inventory 3.00',
        ], $this->journalLines('web_order', $day['returned'], branchId: $branch));
        $this->assertSame([
            'dr sales_returns 120.00', 'dr vat_output 18.00', 'dr delivery_income 60.00', "cr receivables 198.00 customer:{$c}", 'dr inventory 1.00', 'cr cogs 1.00',
        ], $this->journalLines('web_order_return', $day['return'], branchId: $branch));
        $this->assertSame(["dr receivables 198.00 customer:{$c}", 'cr bank 198.00'], $this->journalLines('web_order_refund', $day['entries']['return_refund'], branchId: $branch));

        // A paid order cancelled before delivery: its payment and refund only — no revenue, nothing to reverse.
        $this->assertSame(['dr bank 510.00', "cr receivables 510.00 customer:{$c}"], $this->journalLines('web_order_payment', $day['entries']['cancelled'], branchId: $branch));
        $this->assertSame(["dr receivables 510.00 customer:{$c}", 'cr mobile 510.00'], $this->journalLines('web_order_refund', $day['entries']['cancel_refund'], branchId: $branch));
        $this->assertSame(0, $this->journalCount('web_order', $day['cancelled']));

        // Idempotent: the safety net posts nothing twice.
        $count = DB::table('journals')->count();
        $this->artisan('accounting:post', ['--from' => '2020-01-01'])->assertSuccessful();
        $this->assertSame($count, DB::table('journals')->count());

        $this->assertBooksBalance($day['customer']);

        // Rules read only their own organization's documents.
        $rival = $this->provisionTenant('Rival Retail')['organization'];
        foreach (self::TYPES as $type) {
            $this->assertSame(0, app(PostingRules::class)->get($type)->candidates($rival->id, '2020-01-01')->count(), "{$type} candidates of another organization");
        }
        $this->assertNull(app(PostingRules::class)->get('web_order')->build($rival->id, $day['prepaid']));
    }

    public function test_accounting_post_backfills_web_orders_that_were_never_queued(): void
    {
        Queue::fake();
        $day = $this->webDay();
        $this->assertSame(0, DB::table('journals')->whereIn('source_type', self::TYPES)->count(), 'nothing posted while the queue is down');

        $this->artisan('accounting:post')->assertSuccessful();

        foreach ($this->documents($day) as [$type, $id]) {
            $this->assertSame(1, $this->journalCount($type, $id), "{$type} backfilled");
        }
        $this->assertSame(0, $this->journalCount('web_order', $day['cancelled']));
        $this->assertBooksBalance($day['customer']);
    }

    public function test_posting_failures_are_recorded_without_breaking_the_orders_and_accounting_post_catches_up(): void
    {
        $rules = app(PostingRules::class);
        foreach (self::TYPES as $type) {
            $rules->add($this->failingRule($type));
        }

        $day = $this->webDay();

        $this->assertSame(['delivered', 'delivered', 'delivered', 'cancelled'], array_map(
            fn (string $id) => DB::table('orders')->where('id', $id)->value('status'),
            [$day['prepaid'], $day['cod'], $day['returned'], $day['cancelled']],
        ));
        $this->assertSame('refunded', DB::table('order_returns')->where('id', $day['return'])->value('status'));
        $this->assertSame(0, DB::table('journals')->whereIn('source_type', self::TYPES)->count());
        foreach ($this->documents($day) as [$type, $id]) {
            $this->assertSame('Ledger unavailable', DB::table('accounting_posting_failures')->where('source_type', $type)->where('source_id', $id)->value('error'), "{$type} failure recorded");
        }

        foreach ([WebOrderRule::class, WebOrderPaymentRule::class, WebOrderRefundRule::class, WebOrderReturnRule::class, CodRemittanceRule::class] as $class) {
            $rules->add(app($class));
        }
        $this->artisan('accounting:post')->assertSuccessful();

        foreach ($this->documents($day) as [$type, $id]) {
            $this->assertSame(1, $this->journalCount($type, $id), "{$type} posted by the safety net");
        }
        $this->assertSame(0, DB::table('accounting_posting_failures')->count());
        $this->assertBooksBalance($day['customer']);
    }

    public function test_rolled_back_web_order_steps_post_nothing(): void
    {
        $this->registerShopper(self::HOST);
        $bank = $this->customerOrder(['JUICE' => 1], 'bank_transfer');
        $cod = $this->customerOrder(['PILLS' => 1]);
        $this->advance($cod, 'shipped');
        $codId = $this->orderId($cod);
        $org = $this->tenant['organization'];
        $admin = (string) $this->tenant['admin']->id;
        $workflow = fn () => app(OrderWorkflow::class);

        $this->rolledBack(fn () => $workflow()->confirmPayment($this->orderModel($bank), 'TXN-1', $admin));
        $this->rolledBack(fn () => $workflow()->deliver($this->orderModel($cod), $admin));
        $this->assertSame(0, DB::table('journals')->whereIn('source_type', self::TYPES)->count());

        $this->inTenant($org, fn () => $workflow()->deliver($this->orderModel($cod), $admin));
        $this->assertSame(1, $this->journalCount('web_order', $codId), 'delivered for real');
        $courier = $this->inTenant($org, fn () => Courier::query()->where('name', 'Pathao')->value('id'));
        $this->rolledBack(fn () => app(RecordCodRemittance::class)([
            'courier_id' => $courier, 'received_at' => $this->today(), 'method' => 'cash', 'fee_amount' => '10', 'order_ids' => [$codId],
        ], $admin));

        $this->assertSame(0, DB::table('cod_remittances')->count());
        $this->assertSame(0, DB::table('journals')->whereIn('source_type', ['web_order_payment', 'cod_remittance'])->count());
        $this->assertSame(0, DB::table('accounting_posting_failures')->count());
    }

    /**
     * One shopper's web orders, all paid and settled by the end of the day:
     *  - prepaid: 2 juice by bank transfer (336), confirmed then delivered;
     *  - cod: 3 pills (360) delivered, remitted by Pathao with a 25.50 fee, by bank transfer;
     *  - returned: 3 juice (474) delivered, COD recorded by hand; 1 juice + the delivery fee returned (198), refunded by bank transfer;
     *  - cancelled: 1 shirt by bank transfer (510), confirmed then cancelled with a mobile banking refund.
     *
     * @return array{customer: string, branch: string, prepaid: string, cod: string, returned: string, cancelled: string, return: string, remittance: string, entries: array<string, string>}
     */
    private function webDay(): array
    {
        $this->registerShopper(self::HOST);
        $prepaid = $this->customerOrder(['JUICE' => 2], 'bank_transfer');
        $cod = $this->customerOrder(['PILLS' => 3]);
        $returned = $this->customerOrder(['JUICE' => 3]);
        $cancelled = $this->customerOrder(['SHIRT' => 1], 'bank_transfer');
        $ids = array_map(fn (string $number) => $this->orderId($number), compact('prepaid', 'cod', 'returned', 'cancelled'));
        $this->clearBrowser();
        $this->actingAsUser($this->tenant['admin']);
        $admin = (string) $this->tenant['admin']->id;

        $this->act($ids['prepaid'], 'confirm-payment', ['reference' => 'TXN-1'])->assertOk();
        $this->advance($prepaid, 'delivered');

        $this->advance($cod, 'delivered');
        $courier = $this->inTenant($this->tenant['organization'], fn () => Courier::query()->where('name', 'Pathao')->value('id'));
        $remittance = $this->postJson('/api/v1/cod-remittances', [
            'courier_id' => $courier, 'reference' => 'PTH-1', 'received_at' => $this->today(), 'method' => 'bank_transfer', 'fee_amount' => '25.50', 'order_ids' => [$ids['cod']],
        ], ['Idempotency-Key' => (string) Str::uuid()])->assertCreated()->assertJsonPath('data.net_amount', '334.50')->json('data.id');

        $this->advance($returned, 'delivered');
        $this->inTenant($this->tenant['organization'], fn () => app(OrderWorkflow::class)->recordCodPayment($this->orderModel($returned), 'COD-1', $admin));
        $line = DB::table('order_lines')->where('order_id', $ids['returned'])->value('id');
        $return = $this->postJson("/api/v1/web-orders/{$ids['returned']}/returns", ['reason_code' => 'damaged', 'lines' => [['order_line_id' => $line, 'quantity' => 1]]], ['Idempotency-Key' => (string) Str::uuid()])
            ->assertCreated()->json('data.id');
        $this->step($return, 'approve', ['shipping_refund' => '60']);
        $this->step($return, 'receive', ['lines' => [['order_line_id' => $line, 'restock' => true]]]);
        $this->step($return, 'refund', ['method' => 'bank_transfer', 'reference' => 'TXN-R']);

        $this->act($ids['cancelled'], 'confirm-payment', ['reference' => 'TXN-2'])->assertOk();
        $this->act($ids['cancelled'], 'cancel', ['reason' => 'Out of stock', 'refund' => ['method' => 'mobile_banking', 'reference' => 'BK-9']])->assertOk();

        $entry = fn (string $type, string $sourceId) => (string) DB::table('payments')->where('source_type', $type)->where('source_id', $sourceId)->value('id');

        return $ids + [
            'customer' => (string) DB::table('orders')->where('id', $ids['prepaid'])->value('customer_id'),
            'branch' => (string) DB::table('orders')->where('id', $ids['prepaid'])->value('branch_id'),
            'return' => $return,
            'remittance' => $remittance,
            'entries' => [
                'prepaid' => $entry('online_order', $ids['prepaid']),
                'cod' => $entry('online_order', $ids['cod']),
                'returned' => $entry('online_order', $ids['returned']),
                'cancelled' => $entry('online_order', $ids['cancelled']),
                'return_refund' => $entry('online_order_refund', $return),
                'cancel_refund' => $entry('online_order_refund', $ids['cancelled']),
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $day
     * @return list<array{0: string, 1: string}>
     */
    private function documents(array $day): array
    {
        return [
            ['web_order', $day['prepaid']], ['web_order', $day['cod']], ['web_order', $day['returned']],
            ['web_order_payment', $day['entries']['prepaid']], ['web_order_payment', $day['entries']['returned']], ['web_order_payment', $day['entries']['cancelled']],
            ['web_order_refund', $day['entries']['return_refund']], ['web_order_refund', $day['entries']['cancel_refund']],
            ['web_order_return', $day['return']],
            ['cod_remittance', $day['remittance']],
        ];
    }

    private function assertBooksBalance(string $customer): void
    {
        $books = $this->books($this->tenant['organization']);
        $this->assertSame($books['debit'], $books['credit'], 'the trial balance is equal');
        $this->assertSame($books['assets'], $books['liabilities_and_equity'], 'assets = liabilities + equity + current profit');
        $this->assertSame('0.00', $books['balances']['receivables'], 'every web order is settled');
        $this->assertSame('0.00', (string) DB::table('journal_lines as l')->join('accounts as a', 'a.id', '=', 'l.account_id')
            ->where('a.system_key', 'receivables')->where('l.party_id', $customer)
            ->selectRaw('COALESCE(SUM(l.debit - l.credit), 0)::numeric(18, 2)::text as balance')->value('balance'), 'the customer owes nothing');
        $this->assertSame([], DB::table('accounting_posting_failures')->pluck('error')->all());
    }

    private function failingRule(string $type): PostingRule
    {
        return new class($type) implements PostingRule
        {
            public function __construct(private readonly string $type) {}

            public function sourceType(): string
            {
                return $this->type;
            }

            public function build(string $organizationId, string $sourceId): ?JournalDraft
            {
                throw new RuntimeException('Ledger unavailable');
            }

            public function candidates(string $organizationId, string $fromDate): Builder
            {
                return DB::table('orders')->whereRaw('false')->select('id as source_id');
            }
        };
    }

    private function rolledBack(callable $step): void
    {
        try {
            $this->inTenant($this->tenant['organization'], fn () => DB::transaction(function () use ($step) {
                $step();

                throw new RuntimeException('the caller fails afterwards');
            }));
            $this->fail('The transaction should have been rolled back.');
        } catch (RuntimeException $e) {
            $this->assertSame('the caller fails afterwards', $e->getMessage());
        }
    }

    private function orderId(string $number): string
    {
        return $this->orderModel($number)->id;
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function act(string $orderId, string $action, array $body = []): TestResponse
    {
        return $this->postJson("/api/v1/web-orders/{$orderId}/{$action}", $body, ['Idempotency-Key' => (string) Str::uuid()]);
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function step(string $returnId, string $action, array $body = []): void
    {
        $this->postJson("/api/v1/web-order-returns/{$returnId}/{$action}", $body, ['Idempotency-Key' => (string) Str::uuid()])->assertOk();
    }
}
