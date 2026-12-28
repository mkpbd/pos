<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Storefront\Domain\Builder\AppPages;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * U8, accounting: the pages and windows that post to the ledger. Their pieces are `protected`: the
 * server takes other words for each of them, and refuses a design that hides one or leaves it out.
 */
class AppPageDesignsU8AccountingTest extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    /** @return array<string, array{string, string, string, string}> page, its permission, one of its parts, one of that part's fields */
    public static function pages(): array
    {
        return [
            'a new journal' => ['accounting.journals.new', 'accounting.manage', 'balance', 'credits'],
            'opening balances' => ['accounting.opening-balances', 'accounting.manage', 'actions', 'post'],
            'a reconciliation' => ['accounting.reconciliations.reconciliation', 'accounting.view', 'figures', 'difference'],
            'an account' => ['window.accounting.account', 'accounting.view', 'form', 'code'],
            'a transfer' => ['window.accounting.transfer', 'accounting.view', 'form', 'fee_amount'],
            'a reversal' => ['window.accounting.reverse-journal', 'accounting.view', 'footer', 'submit'],
        ];
    }

    #[DataProvider('pages')]
    public function test_nothing_that_posts_to_the_ledger_can_be_left_out_or_hidden(string $page, string $permission, string $part, string $field): void
    {
        $this->openStore('Berry Kids', 'berry.test');
        $definition = AppPages::find($page);
        $this->assertSame([[$permission]], $definition['permissions']);
        foreach (array_diff_key($definition['parts'], ['page' => 1, 'tabs' => 1] + (str_starts_with($page, 'window.') ? [] : ['header' => 1])) as $id => $one) {
            $this->assertArrayHasKey("{$page}:{$id}", AppPages::requiredParts($page));
            $this->assertNotContains(false, array_column($one['fields'], 'required'), $id);
        }

        $created = $this->postJson(self::DOCS, ['kind' => 'app', 'key' => "app:{$page}", 'title' => 'Books', 'from' => 'starter'])->assertCreated()->json('data');
        $url = self::DOCS."/{$created['id']}";
        $this->postJson("{$url}/publish")->assertOk();
        $starter = $this->getJson($url)->json('data.content');
        $save = function (callable $change) use ($url, $starter, $page, $part) {
            $content = $starter;
            $elements = &$content['sections'][0]['columns'][0]['elements'];
            $elements = array_values(array_filter(array_map(fn (array $one) => ($one['props']['part'] ?? null) === "{$page}:{$part}" ? $change($one) : $one, $elements)));

            return $this->putJson("{$url}/draft", ['revision' => $this->getJson($url)->json('data.draft_revision'), 'content' => $content]);
        };
        $withField = fn (array $more) => function (array $element) use ($field, $more) {
            $element['props']['fields'] = array_map(fn (array $one) => $one['id'] === $field ? $more + $one : $one, $element['props']['fields']);

            return $element;
        };

        // It takes other words; it cannot be hidden.
        $save($withField(['label' => 'Our words']))->assertOk();
        $this->postJson("{$url}/publish")->assertOk();
        $this->assertStringContainsString('cannot be hidden: the page needs it', json_encode($save($withField(['hidden' => true]))->assertUnprocessable()->json('error.details.errors')));

        // Without the part, or with the part hidden on a phone, the design does not go live.
        $save(fn () => null)->assertOk();
        $this->postJson("{$url}/publish")->assertUnprocessable()->assertJsonPath('error.code', 'APP_PART_MISSING')->assertJsonPath('error.details.part', "{$page}:{$part}");
        $save(fn (array $element) => ['visibility' => ['desktop' => true, 'tablet' => true, 'mobile' => false]] + $element)->assertOk();
        $this->postJson("{$url}/publish")->assertUnprocessable()->assertJsonPath('error.code', 'APP_PART_CONDITIONAL');
    }

    /** A design made while the page could only be designed as a whole (U2) stays as it is, and may go live again. */
    public function test_a_design_of_the_page_as_a_whole_still_works(): void
    {
        $this->openStore('Berry Kids', 'berry.test');
        $page = 'accounting.journals.new';
        $id = $this->postJson(self::DOCS, ['kind' => 'app', 'key' => "app:{$page}", 'title' => 'Books', 'from' => 'starter'])->assertCreated()->json('data.id');
        $url = self::DOCS."/{$id}";
        $content = $this->getJson($url)->json('data.content');
        $whole = $content['sections'][0]['columns'][0]['elements'][0];
        $whole['props'] = ['part' => "{$page}:page", 'fields' => [['id' => 'title', 'label' => 'Our books', 'hidden' => false, 'width' => null], ['id' => 'description', 'label' => '', 'hidden' => false, 'width' => null]]];
        $content['sections'][0]['columns'][0]['elements'] = [$whole];
        $this->putJson("{$url}/draft", ['revision' => $this->getJson($url)->json('data.draft_revision'), 'content' => $content])->assertOk();
        $this->postJson("{$url}/publish")->assertOk();
        $this->getJson("/api/v1/app-designs/{$page}")->assertOk()->assertJsonPath('data.sections.0.columns.0.elements.0.props.part', "{$page}:page");
    }
}
