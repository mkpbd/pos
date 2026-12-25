<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Storefront\Domain\Builder\AppPages;
use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * U4: list pages have parts of their own beside the page as a whole (U2). A design holds one or
 * the other: one made before the page had parts stays valid, and what publishing needs follows.
 */
class AppPageDesignsU4Test extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    private const PAGE = 'suppliers';

    /** @var array<string, mixed> */
    private array $t;

    private string $id;

    protected function setUp(): void
    {
        parent::setUp();
        $this->t = $this->openStore('Berry Kids', 'berry.test');
        $this->id = $this->postJson(self::DOCS, ['kind' => 'app', 'key' => 'app:'.self::PAGE, 'title' => 'Suppliers', 'from' => 'starter'])->assertCreated()->json('data.id');
    }

    /**
     * Saves a design that holds these parts (part id => changes of its element).
     *
     * @param  array<string, array<string, mixed>>  $parts
     */
    private function save(array $parts): TestResponse
    {
        $content = BuilderDocumentSchema::blank();
        $elements = [];
        foreach ($parts as $part => $changes) {
            $elements[] = $changes + ['id' => 'p-'.$part, 'type' => 'app_part', 'props' => ['part' => self::PAGE.':'.$part, 'fields' => []]];
        }
        $content['sections'] = [['id' => 's_page', 'type' => 'section', 'props' => ['layout' => 'full-bleed', 'anchor' => null], 'columns' => [['id' => 'c_page', 'width' => ['base' => 100], 'elements' => $elements]]]];
        $revision = $this->inTenant($this->t['organization'], fn () => BuilderDocument::query()->findOrFail($this->id)->draft_revision);

        return $this->putJson(self::DOCS."/{$this->id}/draft", ['revision' => $revision, 'content' => $content]);
    }

    private function publish(): TestResponse
    {
        return $this->postJson(self::DOCS."/{$this->id}/publish");
    }

    /** @return list<string> the errors of the page check */
    private function errors(): array
    {
        $issues = $this->postJson(self::DOCS."/{$this->id}/check")->assertOk()->json('data.issues');

        return array_column(array_filter($issues, fn (array $issue) => $issue['severity'] === 'error'), 'code');
    }

    public function test_a_design_starts_with_the_parts_and_may_leave_out_those_the_page_can_do_without(): void
    {
        $starter = $this->getJson(self::DOCS."/{$this->id}")->assertOk()->json('data.content.sections.0.columns.0.elements');
        $this->assertSame(['suppliers:header', 'suppliers:filters', 'suppliers:table', 'suppliers:pagination'], array_column(array_column($starter, 'props'), 'part'));
        $this->publish()->assertOk();

        $this->save(['table' => [], 'header' => [], 'pagination' => []])->assertOk();
        $this->assertSame([], $this->errors());
        $this->publish()->assertOk();

        $this->save(['header' => [], 'pagination' => []])->assertOk();
        $this->assertSame(['APP_PART_MISSING'], $this->errors());
        $this->publish()->assertStatus(422)->assertJsonPath('error.code', 'APP_PART_MISSING')->assertJsonPath('error.details.part', 'suppliers:table');
    }

    public function test_the_page_as_a_whole_stands_for_all_its_parts(): void
    {
        // As a design made before the page had parts of its own.
        $this->save(['page' => ['translations' => ['bn' => ['fields.title.label' => 'মহাজন']]]])->assertOk();
        $this->assertSame([], $this->errors());
        $this->publish()->assertOk();
        $live = $this->getJson('/api/v1/app-designs/suppliers?lang=bn')->assertOk()->json('data.sections.0.columns.0.elements');
        $this->assertSame(['suppliers:page'], array_column(array_column($live, 'props'), 'part'));
        $this->assertSame('মহাজন', $live[0]['props']['fields'][0]['label']);

        // It has to show, always.
        $this->save(['page' => ['hidden' => true]])->assertOk();
        $this->assertSame(['APP_PART_HIDDEN'], $this->errors());
        $this->publish()->assertStatus(422)->assertJsonPath('error.code', 'APP_PART_HIDDEN');
        $this->save(['page' => ['visibility' => ['desktop' => true, 'tablet' => true, 'mobile' => false]]])->assertOk();
        $this->publish()->assertStatus(422)->assertJsonPath('error.code', 'APP_PART_CONDITIONAL');
    }

    public function test_no_part_stands_beside_the_page_as_a_whole(): void
    {
        foreach ([['page', 'filters'], ['filters', 'page']] as $parts) {
            $errors = $this->save(array_fill_keys($parts, []))->assertStatus(422)->json('error.details.errors');
            $this->assertSame([['APP_PART_DUPLICATE', 'p-filters']], array_map(fn (array $error) => [$error['code'], $error['node_id']], $errors));
        }
    }

    public function test_a_page_with_parts_needs_some_of_them_and_can_still_be_designed_as_a_whole(): void
    {
        $withParts = array_filter(AppPages::all(), fn (array $page) => count($page['parts']) > 1);
        $this->assertGreaterThanOrEqual(2, count($withParts));
        foreach (AppPages::all() as $page => $definition) {
            $whole = "{$page}:page";
            $this->assertSame($whole, AppPages::wholePart($page), $page);
            $this->assertSame([$whole => $definition['parts']['page']['label']], AppPages::requiredParts($page, [$whole]), $page);
            $starter = array_column(array_column(AppPages::starter($page)['sections'][0]['columns'][0]['elements'], 'props'), 'part');
            if (! isset($withParts[$page])) {
                $this->assertSame([$whole], $starter, $page);

                continue;
            }
            $this->assertNotContains($whole, $starter, $page);
            $required = array_keys(AppPages::requiredParts($page));
            $this->assertNotContains($whole, $required, $page);
            $this->assertContains("{$page}:header", $required, $page);
        }
    }
}
