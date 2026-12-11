<?php

namespace App\Modules\Accounting\Tests\Feature;

use App\Modules\Accounting\Application\Contracts\JournalPoster;
use App\Modules\Accounting\Application\Posting\JournalDraft;
use App\Modules\Accounting\Application\Posting\JournalLineDraft;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Application\Posting\PostingRules;
use App\Modules\Accounting\Application\Services\AccountingSettings;
use App\Modules\Accounting\Application\Services\AutomaticPosting;
use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Accounting\Infrastructure\Jobs\PostSourceDocument;
use App\Modules\Accounting\Infrastructure\Models\Journal;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Database\Query\Builder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use RuntimeException;
use Tests\TestCase;

/**
 * ACC1 §1: the JournalPoster contract and the automatic posting machinery, with a test rule —
 * after commit only, idempotent, failures recorded without touching the caller, posting off /
 * posted_from, rounding to suspense, reversals of another source, lazy expense category
 * accounts and the `accounting:post` backfill.
 */
class PostingContractTest extends TestCase
{
    use InteractsWithTenancy, RefreshDatabase;

    private FakeRule $rule;

    private string $organizationId;

    private string $branchId;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        ['organization' => $org, 'branch' => $branch, 'admin' => $admin] = $this->provisionTenant();
        [$this->organizationId, $this->branchId, $this->admin] = [$org->id, $branch->id, $admin];
        $this->rule = new FakeRule;
        $this->app->make(PostingRules::class)->add($this->rule);
        $this->app->make(PostingRules::class)->add(new FakeReversalRule($this->rule));
        app(TenantContext::class)->setOrganization($org->id);
        // The test documents are dated November 2026.
        app(AccountingSettings::class)->update($org->id, ['posted_from' => '2026-01-01']);
    }

    public function test_journals_are_queued_after_commit_and_posted_once(): void
    {
        Queue::fake();
        $saleId = $this->rule->sale('1150.00', '1000.00', '150.00');

        DB::transaction(function () use ($saleId) {
            app(JournalPoster::class)->queue('fake_sale', $saleId);
            Queue::assertNothingPushed();
        });
        Queue::assertPushed(PostSourceDocument::class, fn (PostSourceDocument $job) => $job->sourceId === $saleId && $job->organizationId === $this->organizationId);

        // A rolled-back document queues nothing.
        Queue::fake();
        try {
            DB::transaction(function () {
                app(JournalPoster::class)->queue('fake_sale', (string) Str::uuid());
                throw new RuntimeException('sale failed');
            });
        } catch (RuntimeException) {
        }
        Queue::assertNothingPushed();
    }

    public function test_the_job_posts_balanced_lines_and_is_idempotent(): void
    {
        $saleId = $this->rule->sale('1150.00', '1000.00', '150.00');
        DB::transaction(fn () => app(JournalPoster::class)->queue('fake_sale', $saleId));
        app(JournalPoster::class)->queue('fake_sale', $saleId);
        (new PostSourceDocument($this->organizationId, 'fake_sale', $saleId))->handle(app(TenantContext::class), app(AutomaticPosting::class));

        $journals = Journal::query()->where('source_type', 'fake_sale')->get();
        $this->assertCount(1, $journals);
        $journal = $journals->first();
        $this->assertSame(['post', $saleId, 'S-1', $this->branchId, 'JV-000001'], [$journal->kind, $journal->source_id, $journal->source_number, $journal->branch_id, $journal->number]);
        $this->assertSame([
            ['1010', '1150.00', '0.00', 'customer'],
            ['4010', '0.00', '1000.00', null],
            ['2100', '0.00', '150.00', null],
        ], $this->lines($journal));
    }

    public function test_failures_are_recorded_without_breaking_the_caller_and_cleared_on_success(): void
    {
        $saleId = $this->rule->sale('100.00', '100.00', '0.00');
        $this->rule->failing = true;

        // On the sync queue the job runs right after commit; its failure must not reach the caller.
        DB::transaction(fn () => app(JournalPoster::class)->queue('fake_sale', $saleId));
        $this->assertSame(0, Journal::query()->count());
        $failure = DB::table('accounting_posting_failures')->where('source_id', $saleId)->first();
        $this->assertSame(['fake_sale', 1, 'Source document unreadable'], [$failure->source_type, (int) $failure->attempts, $failure->error]);

        DB::transaction(fn () => app(JournalPoster::class)->queue('fake_sale', $saleId));
        $this->assertSame(2, (int) DB::table('accounting_posting_failures')->where('source_id', $saleId)->value('attempts'));
        $this->actingAsUser($this->admin);
        $this->getJson('/api/v1/accounting/posting-status')->assertOk()
            ->assertJsonPath('data.failures.0.source_id', $saleId)
            ->assertJsonPath('data.failures.0.attempts', 2)
            ->assertJsonPath('data.unposted_counts.fake_sale', 1);

        $this->rule->failing = false;
        $this->artisan('accounting:post', ['--organization' => $this->organizationId])->assertSuccessful();
        $this->assertSame(1, Journal::query()->where('source_id', $saleId)->count());
        $this->assertSame(0, DB::table('accounting_posting_failures')->count());
        $this->getJson('/api/v1/accounting/posting-status')->assertJsonPath('data.failures', [])->assertJsonPath('data.unposted_counts.fake_sale', 0);
    }

    public function test_posting_off_and_documents_before_posted_from_are_skipped(): void
    {
        $settings = app(AccountingSettings::class);
        $settings->update($this->organizationId, ['posting_enabled' => false]);
        Queue::fake();
        $whileOff = $this->rule->sale('10.00', '10.00', '0.00');
        app(JournalPoster::class)->queue('fake_sale', $whileOff);
        Queue::assertNothingPushed();

        $settings->update($this->organizationId, ['posting_enabled' => true, 'posted_from' => '2026-11-01']);
        $old = $this->rule->sale('20.00', '20.00', '0.00', date: '2026-10-31');
        $new = $this->rule->sale('30.00', '30.00', '0.00', date: '2026-11-01');
        $this->artisan('accounting:post')->assertSuccessful();
        // The hourly run catches up what was skipped while posting was off, but nothing before posted_from.
        $this->assertEqualsCanonicalizing([$whileOff, $new], Journal::query()->where('source_type', 'fake_sale')->pluck('source_id')->all());

        // A re-post from an earlier day backfills (once).
        $this->artisan('accounting:post', ['--from' => '2026-10-01', '--source' => 'fake_sale'])->assertSuccessful();
        $this->artisan('accounting:post', ['--from' => '2026-10-01'])->assertSuccessful();
        $this->assertEqualsCanonicalizing([$whileOff, $old, $new], Journal::query()->where('source_type', 'fake_sale')->pluck('source_id')->all());
        $this->artisan('accounting:post', ['--source' => 'nope'])->assertFailed();
    }

    public function test_small_rounding_differences_go_to_suspense_and_larger_ones_fail(): void
    {
        $saleId = $this->rule->sale('100.03', '100.00', '0.00');
        app(JournalPoster::class)->queue('fake_sale', $saleId);
        $journal = Journal::query()->where('source_id', $saleId)->firstOrFail();
        $this->assertSame(['1900', '0.00', '0.03', null], $this->lines($journal)[2]);

        $badId = $this->rule->sale('100.06', '100.00', '0.00');
        app(JournalPoster::class)->queue('fake_sale', $badId);
        $this->assertSame(0, Journal::query()->where('source_id', $badId)->count());
        $this->assertStringContainsString('does not balance', (string) DB::table('accounting_posting_failures')->where('source_id', $badId)->value('error'));
    }

    public function test_a_reversal_source_posts_the_exact_opposite_of_the_original_journal(): void
    {
        $saleId = $this->rule->sale('575.00', '500.00', '75.00');
        // The cancellation runs first: the sale is posted on the way.
        app(JournalPoster::class)->queue('fake_cancellation', $saleId);
        app(JournalPoster::class)->queue('fake_sale', $saleId);

        $sale = Journal::query()->where('source_type', 'fake_sale')->firstOrFail();
        $reversal = Journal::query()->where('source_type', 'fake_cancellation')->firstOrFail();
        $this->assertSame(['reversal', $sale->id, '2026-11-20'], [$reversal->kind, $reversal->reverses_journal_id, $reversal->date->toDateString()]);
        $this->assertSame(
            array_map(fn ($l) => [$l[0], $l[2], $l[1], $l[3]], $this->lines($sale)),
            $this->lines($reversal),
        );
        $this->assertSame(2, Journal::query()->count());

        // Not posted (before posted_from) → nothing to reverse.
        app(AccountingSettings::class)->update($this->organizationId, ['posted_from' => '2026-11-01']);
        $oldSale = $this->rule->sale('10.00', '10.00', '0.00', date: '2026-10-01');
        app(JournalPoster::class)->queue('fake_cancellation', $oldSale);
        $this->assertSame(2, Journal::query()->count());
    }

    public function test_expense_category_accounts_are_created_under_6010_on_first_use(): void
    {
        $category = (string) Str::uuid();
        $this->rule->drafts[$id = (string) Str::uuid()] = new JournalDraft(app(AccountingSettings::class)->today($this->organizationId), 'Electricity bill', $this->branchId, 'EXP-1', [
            JournalLineDraft::debit(SystemAccount::expenseCategory($category), '800.00', accountName: 'Utilities'),
            JournalLineDraft::credit(SystemAccount::CASH, '800.00'),
        ]);
        app(JournalPoster::class)->queue('fake_sale', $id);

        $account = DB::table('accounts')->where('system_key', "expense_category:{$category}")->first();
        $this->assertSame(['6011', 'Utilities', 'expense'], [$account->code, $account->name, $account->type]);
        $this->assertSame(DB::table('accounts')->where('system_key', 'expenses')->value('id'), $account->parent_id);
        $this->assertSame([['6011', '800.00', '0.00', null], ['1010', '0.00', '800.00', null]], $this->lines(Journal::query()->where('source_id', $id)->firstOrFail()));
    }

    public function test_draft_lines_reject_invalid_amounts(): void
    {
        $this->assertThrows(fn () => new JournalLineDraft('cash', '10.00', '10.00'), \InvalidArgumentException::class);
        $this->assertThrows(fn () => new JournalLineDraft('cash', '0.00', '0.00'), \InvalidArgumentException::class);
        $this->assertThrows(fn () => new JournalLineDraft('cash', '-1.00'), \InvalidArgumentException::class);
        $this->assertSame('mobile_bkash', SystemAccount::forPaymentMethod('bkash'), 'WAL1: Send Money lands in its wallet (mobile until mapped)');
        $this->assertSame('mobile_nagad', SystemAccount::forPaymentMethod('mobile_banking', 'nagad'));
        $this->assertSame('mobile', SystemAccount::forPaymentMethod('mobile_banking'));
        $this->assertSame('cash', SystemAccount::forPaymentMethod('cash', 'nagad'));
        $this->assertSame('bank', SystemAccount::forPaymentMethod('bank_transfer'));
        $this->assertSame('bank', SystemAccount::forPaymentMethod('cheque'));
        $this->assertSame('suspense', SystemAccount::forPaymentMethod('other'));
    }

    /**
     * @return list<array{0: string, 1: string, 2: string, 3: ?string}>
     */
    private function lines(Journal $journal): array
    {
        return DB::table('journal_lines as l')->join('accounts as a', 'a.id', '=', 'l.account_id')
            ->where('l.journal_id', $journal->id)->orderBy('l.position')
            ->get(['a.code', 'l.debit', 'l.credit', 'l.party_type'])
            ->map(fn ($l) => [(string) $l->code, (string) $l->debit, (string) $l->credit, $l->party_type])->all();
    }
}

/** A test source: "sales" held in memory. */
class FakeRule implements PostingRule
{
    /** @var array<string, JournalDraft> */
    public array $drafts = [];

    public bool $failing = false;

    public function sale(string $total, string $net, string $vat, string $date = '2026-11-20'): string
    {
        $id = (string) Str::uuid();
        $customer = (string) Str::uuid();
        $branch = DB::table('branches')->value('id');
        $this->drafts[$id] = new JournalDraft($date, 'Sale S-1', $branch, 'S-1', array_values(array_filter([
            JournalLineDraft::debit(SystemAccount::CASH, $total, partyType: 'customer', partyId: $customer),
            JournalLineDraft::credit(SystemAccount::SALES, $net),
            $vat === '0.00' ? null : JournalLineDraft::credit(SystemAccount::VAT_OUTPUT, $vat),
        ])));

        return $id;
    }

    public function sourceType(): string
    {
        return 'fake_sale';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        if ($this->failing) {
            throw new RuntimeException('Source document unreadable');
        }

        return $this->drafts[$sourceId] ?? null;
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        $ids = array_keys(array_filter($this->drafts, fn (JournalDraft $d) => $d->date >= $fromDate));

        return DB::query()->fromRaw('unnest(?::uuid[]) as c(source_id)', ['{'.implode(',', $ids).'}'])->select('source_id');
    }
}

/** A test cancellation: reverses the fake sale's journal, dated 2026-11-20. */
class FakeReversalRule implements PostingRule
{
    public function __construct(private readonly FakeRule $sales) {}

    public function sourceType(): string
    {
        return 'fake_cancellation';
    }

    public function build(string $organizationId, string $sourceId): ?JournalDraft
    {
        return isset($this->sales->drafts[$sourceId])
            ? JournalDraft::reversalOf('fake_sale', $sourceId, '2026-11-20', 'Sale cancelled', sourceNumber: 'S-1')
            : null;
    }

    public function candidates(string $organizationId, string $fromDate): Builder
    {
        return DB::query()->fromRaw('unnest(?::uuid[]) as c(source_id)', ['{}'])->select('source_id');
    }
}
