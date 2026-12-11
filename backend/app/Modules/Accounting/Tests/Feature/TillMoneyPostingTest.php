<?php

namespace App\Modules\Accounting\Tests\Feature;

use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Application\Posting\PostingRules;
use App\Modules\Accounting\Application\Posting\Rules\CashInRule;
use App\Modules\Accounting\Application\Posting\Rules\CashOutRule;
use App\Modules\Accounting\Application\Posting\Rules\GiftCardIssueRule;
use App\Modules\Accounting\Application\Posting\Rules\GiftCardSaleRule;
use App\Modules\Accounting\Application\Posting\Rules\GiftCardVoidRule;
use App\Modules\Accounting\Application\Posting\Rules\RegisterCloseRule;
use App\Modules\Accounting\Application\Posting\Rules\SafeDropRule;
use App\Modules\Accounting\Application\Posting\Rules\StoreCreditAdjustmentRule;
use App\Modules\Accounting\Application\Posting\Rules\StoreCreditTopUpRule;
use App\Modules\Accounting\Application\Posting\Rules\StoreCreditWithdrawalRule;
use App\Modules\Accounting\Application\Services\ChartOfAccounts;
use App\Modules\Accounting\Domain\AccountType;
use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Accounting\Tests\Concerns\ReadsJournals;
use App\Modules\Payments\Application\Actions\CloseRegisterSession;
use App\Modules\Payments\Application\Actions\RecordCashMovement;
use App\Modules\Payments\Domain\PaymentDirection;
use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\StoredValue\Application\Actions\IssueVoucher;
use App\Modules\StoredValue\Application\Actions\MoveStoreCreditMoney;
use App\Modules\StoredValue\Application\Actions\SellGiftCard;
use Illuminate\Database\Query\Builder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use RuntimeException;
use Tests\TestCase;

/**
 * ACC1b §B: the journals of store credit, gift cards, register cash in / out and close
 * variances, exchanges and cheques, and the system accounts added to existing charts.
 */
class TillMoneyPostingTest extends TestCase
{
    use InteractsWithSales, InteractsWithTenancy, ReadsJournals, RefreshDatabase;

    /** ACC1b §B source type => rule class. */
    private const RULES = [
        'store_credit_top_up' => StoreCreditTopUpRule::class,
        'store_credit_withdrawal' => StoreCreditWithdrawalRule::class,
        'store_credit_adjustment' => StoreCreditAdjustmentRule::class,
        'gift_card_sale' => GiftCardSaleRule::class,
        'gift_card_issue' => GiftCardIssueRule::class,
        'gift_card_void' => GiftCardVoidRule::class,
        'cash_in' => CashInRule::class,
        'cash_out' => CashOutRule::class,
        'safe_drop' => SafeDropRule::class,
        'register_close' => RegisterCloseRule::class,
    ];

    public function test_store_credit_advances_pay_outs_and_adjustments(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $store = $this->mainStoreId($org);
        $rina = $this->customer($org, 'Rina');
        $this->actingAsUser($admin);
        $this->openSession($admin, $branch->id);
        $party = "customer:{$rina->id}";

        $cash = $this->send("customers/{$rina->id}/store-credit/top-ups", ['store_id' => $store, 'amount' => '500', 'method' => 'cash'])->json('data.entry.id');
        $card = $this->send("customers/{$rina->id}/store-credit/top-ups", ['store_id' => $store, 'amount' => '300', 'method' => 'card'])->json('data.entry.id');
        $out = $this->send("customers/{$rina->id}/store-credit/withdrawals", ['store_id' => $store, 'amount' => '200', 'method' => 'cash'])->json('data.entry.id');
        $up = $this->send("customers/{$rina->id}/store-credit/adjustments", ['amount' => '50', 'reason' => 'Goodwill'])->json('data.entry.id');
        $down = $this->send("customers/{$rina->id}/store-credit/adjustments", ['amount' => '-30', 'reason' => 'Typed twice'])->json('data.entry.id');

        $this->assertSame(['dr cash 500.00', "cr store_credit 500.00 {$party}"], $this->journalLines('store_credit_top_up', $cash, branchId: $branch->id));
        $this->assertSame(['dr card 300.00', "cr store_credit 300.00 {$party}"], $this->journalLines('store_credit_top_up', $card, branchId: $branch->id));
        $this->assertSame("Store credit advance {$this->journal('store_credit_top_up', $cash)->source_number}", $this->journal('store_credit_top_up', $cash)->memo);
        $this->assertSame(["dr store_credit 200.00 {$party}", 'cr cash 200.00'], $this->journalLines('store_credit_withdrawal', $out, branchId: $branch->id));
        $this->assertSame(['dr promotional_vouchers 50.00', "cr store_credit 50.00 {$party}"], $this->journalLines('store_credit_adjustment', $up));
        $this->assertSame(['cr promotional_vouchers 30.00', "dr store_credit 30.00 {$party}"], $this->journalLines('store_credit_adjustment', $down));
        $this->assertNull($this->journal('store_credit_adjustment', $up)->branch_id);

        // The liability in the books = the customer's store credit.
        $this->assertSame('-620.00', $this->books($org)['balances']['store_credit']);
        $this->getJson("/api/v1/customers/{$rina->id}/store-credit")->assertOk()->assertJsonPath('data.balance', '620.00');
        $this->assertIdempotent();
    }

    public function test_gift_card_sales_free_vouchers_and_voids(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $this->openSession($admin, $branch->id);

        $sold = $this->send('gift-cards/sell', ['store_id' => $store, 'amount' => '300', 'payments' => [['method' => 'cash', 'amount' => '100'], ['method' => 'card', 'amount' => '200']]])->json('data.gift_card');
        $voucher = $this->send('gift-cards/vouchers', ['amount' => '50', 'reason' => 'Raffle prize'])->json('data.gift_card');

        $this->assertSame(['dr card 200.00', 'dr cash 100.00', 'cr gift_cards 300.00'], $this->journalLines('gift_card_sale', $sold['id'], branchId: $branch->id));
        $this->assertStringStartsWith('GCS-', (string) $this->journal('gift_card_sale', $sold['id'])->source_number);
        $this->assertSame(['dr promotional_vouchers 50.00', 'cr gift_cards 50.00'], $this->journalLines('gift_card_issue', $voucher['id']));

        // Voided: a free voucher undoes the promotion; a card that was paid for is breakage.
        $this->postJson("/api/v1/gift-cards/{$voucher['id']}/void", ['reason' => 'Issued by mistake'])->assertOk();
        $this->postJson("/api/v1/gift-cards/{$sold['id']}/void", ['reason' => 'Lost'])->assertOk();
        $this->assertSame(['dr gift_cards 50.00', 'cr promotional_vouchers 50.00'], $this->journalLines('gift_card_void', $voucher['id']));
        $this->assertSame(['dr gift_cards 300.00', 'cr other_income 300.00'], $this->journalLines('gift_card_void', $sold['id']));

        $balances = $this->books($org)['balances'];
        $this->assertSame('0.00', $balances['gift_cards']);
        $this->assertSame('0.00', $balances['promotional_vouchers']);
        $this->assertIdempotent();
    }

    public function test_register_cash_in_out_and_close_variances(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $this->actingAsUser($admin);
        $session = $this->openSession($admin, $branch->id);

        $this->send("register-sessions/{$session->id}/cash-movements", ['direction' => 'in', 'amount' => '1000', 'reason' => 'Change from the safe']);
        $this->send("register-sessions/{$session->id}/cash-movements", ['direction' => 'out', 'amount' => '300', 'reason' => 'Bank drop']);
        // REG1: a safe drop is a cash out of its own kind, posted the same way.
        $this->send("register-sessions/{$session->id}/cash-movements", ['direction' => 'out', 'amount' => '100', 'reason' => 'Drop', 'kind' => 'safe_drop']);
        $in = (string) DB::table('payments')->where('source_type', 'cash_in')->value('id');
        $out = (string) DB::table('payments')->where('source_type', 'cash_out')->value('id');
        $drop = (string) DB::table('payments')->where('source_type', 'safe_drop')->value('id');

        $this->assertSame(['dr cash 1000.00', 'cr cash_transfers 1000.00'], $this->journalLines('cash_in', $in, branchId: $branch->id));
        $this->assertSame(['dr cash_transfers 300.00', 'cr cash 300.00'], $this->journalLines('cash_out', $out, branchId: $branch->id));
        $this->assertSame(['dr cash_transfers 100.00', 'cr cash 100.00'], $this->journalLines('safe_drop', $drop, branchId: $branch->id));
        $this->assertSame($session->number, $this->journal('cash_in', $in)->source_number);

        // 600 expected, 590 counted: 10 short.
        $this->postJson("/api/v1/register-sessions/{$session->id}/close", ['counted_cash' => '590'])->assertOk()->assertJsonPath('data.variance', '-10.00');
        $this->assertSame(['cr cash 10.00', 'dr cash_over_short 10.00'], $this->journalLines('register_close', $session->id, branchId: $branch->id));

        // An exact count posts nothing; an over posts the other way.
        $exact = $this->openSession($admin, $branch->id);
        $this->postJson("/api/v1/register-sessions/{$exact->id}/close", ['counted_cash' => '0'])->assertOk();
        $this->assertNull($this->journal('register_close', $exact->id));
        $over = $this->openSession($admin, $branch->id);
        $this->postJson("/api/v1/register-sessions/{$over->id}/close", ['counted_cash' => '5'])->assertOk();
        $this->assertSame(['dr cash 5.00', 'cr cash_over_short 5.00'], $this->journalLines('register_close', $over->id));

        // Cash in the books = what was counted in the drawers.
        $this->assertSame('595.00', $this->books($org)['balances']['cash']);
        $this->assertIdempotent();
        $this->assertNull($this->journal('register_close', $exact->id));
    }

    public function test_an_exchange_moves_value_through_exchange_clearing_and_leaves_it_at_zero(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $shirt = $this->sellable($org, 'Shirt M', '500.00');
        $jeans = $this->sellable($org, 'Jeans', '800.00');
        $store = $this->mainStoreId($org);
        $this->actingAsUser($admin);
        $this->stockUp($store, $shirt, '5', '300.00');
        $this->stockUp($store, $jeans, '5', '450.00');
        $sale = $this->checkout($this->cart($store, [[$shirt, '1']], [['cash', '500']]))->assertCreated()->json('data');

        // The shirt (500) back for jeans (800): 300 more in cash.
        $exchange = $this->exchange($store, $sale, [[$shirt, '1']], [[$jeans, '1']], [['cash', '300']])->json('data');

        $this->assertSame(['dr sales_returns 500.00', 'cr exchange_clearing 500.00', 'dr inventory 300.00', 'cr cogs 300.00'], $this->journalLines('sale_return', $exchange['return']['id'], branchId: $branch->id));
        $this->assertSame(['dr cash 300.00', 'dr exchange_clearing 500.00', 'cr sales 800.00', 'dr cogs 450.00', 'cr inventory 450.00'], $this->journalLines('sale', $exchange['sale']['id'], branchId: $branch->id));
        $balances = $this->books($org)['balances'];
        $this->assertSame('0.00', $balances['exchange_clearing']);
        $this->assertArrayNotHasKey('suspense', $balances);
    }

    public function test_a_cheque_lands_in_the_bank(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $tv = $this->sellable($org, 'TV', '1000.00');
        $store = $this->mainStoreId($org);
        $customer = $this->customer($org, 'Rahim', '5000');
        $this->actingAsUser($admin);
        $this->stockUp($store, $tv, '2', '600.00');
        $this->checkout($this->cart($store, [[$tv, '1']], [['cash', '300']], ['customer_id' => $customer->id]))->assertCreated();

        $payment = $this->send('customer-payments', ['customer_id' => $customer->id, 'branch_id' => $branch->id, 'amount' => '700', 'method' => 'cheque', 'reference' => 'CHQ-1'])->json('data');

        $this->assertSame(['dr bank 700.00', "cr receivables 700.00 customer:{$customer->id}"], $this->journalLines('customer_payment', $payment['id'], branchId: $branch->id));
    }

    public function test_rolled_back_documents_post_nothing(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $store = $this->mainStoreId($org);
        $rina = $this->customer($org, 'Rina');
        $session = $this->openSession($admin, $branch->id);
        $before = DB::table('journals')->count();

        try {
            $this->inTenant($org, fn () => DB::transaction(function () use ($admin, $store, $rina, $session) {
                app(MoveStoreCreditMoney::class)->topUp($admin, $rina->id, ['store_id' => $store, 'amount' => '100', 'method' => 'cash']);
                app(SellGiftCard::class)($admin, ['store_id' => $store, 'amount' => '100', 'payments' => [['method' => 'cash', 'amount' => '100']]]);
                app(IssueVoucher::class)($admin, ['amount' => '20', 'reason' => 'Prize']);
                app(RecordCashMovement::class)($admin, $session, PaymentDirection::In, '50', 'Change');
                app(CloseRegisterSession::class)($admin, $session, ['counted_cash' => '10']);

                throw new RuntimeException('the caller fails afterwards');
            }));
            $this->fail('The transaction should have been rolled back.');
        } catch (RuntimeException $e) {
            $this->assertSame('the caller fails afterwards', $e->getMessage());
        }

        $this->assertSame(0, DB::table('payments')->count());
        $this->assertSame($before, DB::table('journals')->count());
        $this->assertSame(0, DB::table('accounting_posting_failures')->count());
    }

    public function test_a_posting_failure_never_breaks_the_document_and_accounting_post_backfills_every_type(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $store = $this->mainStoreId($org);
        $rina = $this->customer($org, 'Rina');
        $this->actingAsUser($admin);
        $session = $this->openSession($admin, $branch->id);

        $rules = app(PostingRules::class);
        foreach (array_keys(self::RULES) as $type) {
            $rules->add($this->failingRule($type));
        }

        $this->send("customers/{$rina->id}/store-credit/top-ups", ['store_id' => $store, 'amount' => '500', 'method' => 'cash']);
        $this->send("customers/{$rina->id}/store-credit/withdrawals", ['store_id' => $store, 'amount' => '100', 'method' => 'cash']);
        $this->send("customers/{$rina->id}/store-credit/adjustments", ['amount' => '20', 'reason' => 'Goodwill']);
        $sold = $this->send('gift-cards/sell', ['store_id' => $store, 'amount' => '100', 'payments' => [['method' => 'card', 'amount' => '100']]])->json('data.gift_card');
        $this->send('gift-cards/vouchers', ['amount' => '20', 'reason' => 'Prize']);
        $this->postJson("/api/v1/gift-cards/{$sold['id']}/void", ['reason' => 'Lost'])->assertOk();
        $this->send("register-sessions/{$session->id}/cash-movements", ['direction' => 'in', 'amount' => '50', 'reason' => 'Change']);
        $this->send("register-sessions/{$session->id}/cash-movements", ['direction' => 'out', 'amount' => '20', 'reason' => 'Bank']);
        $this->send("register-sessions/{$session->id}/cash-movements", ['direction' => 'out', 'amount' => '10', 'reason' => 'Safe', 'kind' => 'safe_drop']);
        $this->postJson("/api/v1/register-sessions/{$session->id}/close", ['counted_cash' => '410'])->assertOk();

        // Every document stands; every failure is recorded; nothing is posted.
        $this->assertSame('void', DB::table('gift_cards')->where('id', $sold['id'])->value('status'));
        $this->assertSame('closed', DB::table('cash_register_sessions')->where('id', $session->id)->value('status'));
        $failed = DB::table('accounting_posting_failures')->pluck('source_type')->unique()->sort()->values()->all();
        $this->assertSame(collect(array_keys(self::RULES))->sort()->values()->all(), $failed);
        $this->assertSame(0, DB::table('journals')->whereIn('source_type', array_keys(self::RULES))->count());

        foreach (self::RULES as $class) {
            $rules->add(app($class));
        }
        $this->artisan('accounting:post')->assertSuccessful();

        $this->assertSame(0, DB::table('accounting_posting_failures')->count());
        $posted = DB::table('journals')->whereIn('source_type', array_keys(self::RULES))->pluck('source_type')->unique()->sort()->values()->all();
        $this->assertSame(collect(array_keys(self::RULES))->sort()->values()->all(), $posted);
        // 500 − 100 + 50 − 20 − 10 = 420 expected, 410 counted.
        $this->assertSame(['cr cash 10.00', 'dr cash_over_short 10.00'], $this->journalLines('register_close', $session->id));
        $books = $this->books($org);
        $this->assertSame($books['debit'], $books['credit']);
    }

    public function test_an_existing_chart_gets_the_new_system_accounts_on_first_use_without_code_clashes(): void
    {
        ['organization' => $org] = $this->provisionTenant();
        $new = [SystemAccount::CASH_TRANSFERS, SystemAccount::COURIER_RECEIVABLES, SystemAccount::EXCHANGE_CLEARING, SystemAccount::COURIER_CHARGES, SystemAccount::PROMOTIONAL_VOUCHERS, SystemAccount::CASH_OVER_SHORT];
        $chart = app(ChartOfAccounts::class);

        // An ACC1 chart: the old system accounts, and 6020 taken by an expense category.
        $this->inTenant($org, fn () => $chart->ensureSeeded($org->id));
        DB::table('accounts')->where('organization_id', $org->id)->whereIn('system_key', $new)->delete();
        $expenses = (string) DB::table('accounts')->where('organization_id', $org->id)->where('system_key', SystemAccount::EXPENSES)->value('id');
        DB::table('accounts')->insert(['id' => (string) Str::uuid7(), 'organization_id' => $org->id, 'code' => '6020', 'name' => 'Rent', 'type' => AccountType::EXPENSE,
            'parent_id' => $expenses, 'system_key' => SystemAccount::expenseCategory((string) Str::uuid7()), 'is_active' => true, 'created_at' => now(), 'updated_at' => now()]);
        $count = DB::table('accounts')->where('organization_id', $org->id)->count();

        $ids = $this->inTenant($org, fn () => $chart->idsByKey($org->id, [SystemAccount::COURIER_CHARGES, SystemAccount::CASH_TRANSFERS]));
        $this->inTenant($org, fn () => $chart->idsByKey($org->id, $new));

        $this->assertSame($count + 6, DB::table('accounts')->where('organization_id', $org->id)->count());
        $courier = DB::table('accounts')->where('id', $ids[SystemAccount::COURIER_CHARGES])->first();
        $this->assertSame(['6021', $expenses, 'expense'], [$courier->code, $courier->parent_id, $courier->type]);
        $this->assertSame('1050', DB::table('accounts')->where('id', $ids[SystemAccount::CASH_TRANSFERS])->value('code'));
        $this->assertSame(['1110', '1910', '6030', '6090'], DB::table('accounts')->where('organization_id', $org->id)
            ->whereIn('system_key', [SystemAccount::COURIER_RECEIVABLES, SystemAccount::EXCHANGE_CLEARING, SystemAccount::PROMOTIONAL_VOUCHERS, SystemAccount::CASH_OVER_SHORT])
            ->orderBy('code')->pluck('code')->all());
    }

    public function test_a_day_at_the_till_keeps_the_books_balanced(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $this->postFrom($org);
        $rice = $this->sellable($org, 'Rice', '100.00');
        $store = $this->mainStoreId($org);
        $rina = $this->customer($org, 'Rina');
        $this->actingAsUser($admin);
        $this->stockUp($store, $rice, '20', '70.00');
        $session = $this->openSession($admin, $branch->id);

        // An advance of 500 cash, a 200 gift card sold by card, 1000 change in, 400 to the safe.
        $this->send("customers/{$rina->id}/store-credit/top-ups", ['store_id' => $store, 'amount' => '500', 'method' => 'cash']);
        $code = $this->send('gift-cards/sell', ['store_id' => $store, 'amount' => '200', 'payments' => [['method' => 'card', 'amount' => '200']]])->json('data.gift_card.code');
        $this->send("register-sessions/{$session->id}/cash-movements", ['direction' => 'in', 'amount' => '1000', 'reason' => 'Change']);
        $this->send("register-sessions/{$session->id}/cash-movements", ['direction' => 'out', 'amount' => '400', 'reason' => 'Safe']);

        // 3 rice = 300: the gift card (200) and store credit (100).
        $sale = $this->checkout(['store_id' => $store, 'customer_id' => $rina->id, 'lines' => [['variant_id' => $rice->id, 'quantity' => '3']],
            'payments' => [['method' => 'gift_card', 'amount' => '200', 'reference' => $code], ['method' => 'store_credit', 'amount' => '100']]])->assertCreated()->json('data');
        // One rice back for two: 100 more in cash.
        $this->exchange($store, $sale, [[$rice, '1']], [[$rice, '2']], [['cash', '100']]);

        // 500 + 1000 − 400 + 100 = 1200 expected; 1180 counted: 20 short.
        $this->postJson("/api/v1/register-sessions/{$session->id}/close", ['counted_cash' => '1180'])->assertOk()->assertJsonPath('data.variance', '-20.00');

        $this->artisan('accounting:post')->assertSuccessful();
        $this->assertSame(0, DB::table('accounting_posting_failures')->count());
        $books = $this->books($org);
        $this->assertSame($books['debit'], $books['credit']);
        $this->assertSame($books['assets'], $books['liabilities_and_equity']);
        $balances = $books['balances'];
        $this->assertSame('1180.00', $balances['cash']);
        $this->assertSame('200.00', $balances['card']);
        $this->assertSame('-600.00', $balances['cash_transfers']);
        $this->assertSame('0.00', $balances['gift_cards']);
        $this->assertSame('-400.00', $balances['store_credit']);
        $this->assertSame('0.00', $balances['exchange_clearing']);
        $this->assertSame('20.00', $balances['cash_over_short']);
        $this->assertArrayNotHasKey('suspense', $balances);
    }

    /** Re-queued and re-run, nothing is posted twice. */
    private function assertIdempotent(): void
    {
        $journals = DB::table('journals')->count();
        $this->artisan('accounting:post')->assertSuccessful();
        $this->assertSame($journals, DB::table('journals')->count());
        $this->assertSame(0, DB::table('journals')->selectRaw('source_type, source_id, kind')->groupBy('source_type', 'source_id', 'kind')->havingRaw('COUNT(*) > 1')->count());
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function send(string $uri, array $data): TestResponse
    {
        $response = $this->postJson("/api/v1/{$uri}", $data, ['Idempotency-Key' => (string) Str::uuid()]);
        $this->assertContains($response->status(), [200, 201], $response->getContent());

        return $response;
    }

    /**
     * @param  array<string, mixed>  $sale
     * @param  list<array{0: mixed, 1: string}>  $returned
     * @param  list<array{0: mixed, 1: string}>  $lines
     * @param  list<array{0: string, 1: string}>  $payments
     */
    private function exchange(string $store, array $sale, array $returned, array $lines, array $payments): TestResponse
    {
        $saleLines = collect($sale['lines'])->keyBy('variant_id');

        return $this->send('pos/exchanges', $this->cart($store, $lines, $payments) + [
            'return' => [
                'sale_id' => $sale['id'],
                'lines' => array_map(fn (array $r) => ['sale_line_id' => $saleLines[$r[0]->id]['id'], 'quantity' => $r[1]], $returned),
            ],
            'refunds' => [],
        ]);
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
                return DB::table('journals')->whereRaw('false')->select('id as source_id');
            }
        };
    }
}
