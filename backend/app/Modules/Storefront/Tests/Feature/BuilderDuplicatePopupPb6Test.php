<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Date;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * PB6: "Duplicate" for popups and bars — a new popup from another popup's draft with the same
 * settings, switched off and never published; the source (live and switched on) is unchanged;
 * custom HTML is left out without its permission; permissions and isolation.
 */
class BuilderDuplicatePopupPb6Test extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    private const POPUPS = 'http://berry.test/api/v1/store/builder/popups';

    /** @var array<string, mixed> */
    private array $t;

    protected function setUp(): void
    {
        parent::setUp();
        Date::setTestNow('2026-12-23T10:00:00+06:00');
        $this->t = $this->openStore('Berry Kids', 'berry.test');
    }

    /**
     * @param  list<array<string, mixed>>|null  $elements
     */
    private function popup(?array $elements = null): string
    {
        $id = $this->postJson(self::DOCS, ['kind' => 'popup', 'title' => 'Weekend offer'])->assertCreated()->json('data.id');
        $elements ??= [
            ['id' => 'e_heading', 'type' => 'heading', 'props' => ['text' => 'Hello', 'level' => 2], 'translations' => ['bn' => ['text' => 'হ্যালো']]],
            ['id' => 'e_ok', 'type' => 'button', 'props' => ['label' => 'OK', 'link' => ['url' => '/'], 'action' => 'dismiss']],
        ];
        $this->putJson(self::DOCS."/{$id}/draft", ['revision' => 0, 'content' => [
            'schema_version' => 1,
            'popup' => ['layout' => 'bar_bottom', 'priority' => 80, 'label' => 'Weekend'],
            'sections' => [['id' => 's_main', 'type' => 'section', 'columns' => [['id' => 'c_main', 'width' => ['base' => 100], 'elements' => $elements]]]],
        ]])->assertOk();

        return $id;
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function duplicate(string $id, array $body): TestResponse
    {
        return $this->postJson(self::DOCS."/{$id}/duplicate", $body);
    }

    /**
     * @param  list<string>  $permissions
     */
    private function staff(array $permissions): User
    {
        $organization = $this->t['organization'];

        return $this->createUserWithRole($organization, $this->inTenant($organization, function () use ($permissions) {
            $role = Role::query()->create(['name' => 'Editor '.Str::random(4)]);
            $role->permissions()->sync($permissions);

            return $role;
        }));
    }

    public function test_a_popup_is_copied_switched_off_and_unpublished_with_its_settings(): void
    {
        $source = $this->popup();
        $this->postJson(self::DOCS."/{$source}/publish")->assertOk();
        $this->patchJson(self::DOCS."/{$source}", ['active' => true])->assertOk();
        $before = $this->getJson(self::DOCS."/{$source}")->assertOk()->json('data');

        // A key in the body is ignored: the server makes the popup's key.
        $response = $this->duplicate($source, ['title' => 'Weekend offer (copy)', 'key' => 'landing:ignored'])->assertCreated();
        $copy = $response->json('data.document');
        $this->assertSame('popup', $copy['kind']);
        $this->assertSame('Weekend offer (copy)', $copy['title']);
        $this->assertMatchesRegularExpression('/^popup:[0-9a-f-]{36}$/', $copy['key']);
        $this->assertNotSame($before['key'], $copy['key']);
        $this->assertSame([], $response->json('data.dropped_elements'));

        $copied = $this->getJson(self::DOCS."/{$copy['id']}")->assertOk()->json('data');
        $this->assertFalse($copied['active']);
        $this->assertNull($copied['published']);
        $this->assertSame(0, $copied['draft_revision']);
        $this->assertSame($before['content'], $copied['content']);
        $this->assertSame(['bar_bottom', 80, 'Weekend'], [$copied['content']['popup']['layout'], $copied['content']['popup']['priority'], $copied['content']['popup']['label']]);
        $this->assertSame(0, DB::table('builder_documents')->where('key', 'landing:ignored')->count());

        // The source: unchanged, still live and on; shoppers get only the source.
        $after = $this->getJson(self::DOCS."/{$source}")->assertOk()->json('data');
        $this->assertSame([$before['draft_revision'], $before['content'], $before['published'], true], [$after['draft_revision'], $after['content'], $after['published'], $after['active']]);
        $this->assertSame([$source], array_column($this->getJson(self::POPUPS)->assertOk()->json('data.popups'), 'id'));

        $audit = DB::table('audit_logs')->where('action', 'storefront.builder_created')->where('subject_id', $copy['id'])->sole();
        $values = json_decode((string) $audit->new_values, true);
        $this->assertSame(['copy', $source], [$values['from'], $values['source_id']]);

        // The copy publishes and switches on like any popup.
        $this->postJson(self::DOCS."/{$copy['id']}/publish")->assertOk();
        $this->patchJson(self::DOCS."/{$copy['id']}", ['active' => true])->assertOk();
    }

    public function test_custom_html_is_left_out_without_its_permission_and_a_title_is_required(): void
    {
        $source = $this->popup([
            ['id' => 'e_heading', 'type' => 'heading', 'props' => ['text' => 'Hello', 'level' => 2]],
            ['id' => 'e_html', 'type' => 'custom_html', 'props' => ['html' => '<p>Hand made</p>']],
        ]);

        $this->duplicate($source, [])->assertUnprocessable();
        // The admin has storefront.custom_html: kept.
        $kept = $this->duplicate($source, ['title' => 'Kept'])->assertCreated()->json('data.document.id');
        $this->assertSame(['heading', 'custom_html'], array_column($this->getJson(self::DOCS."/{$kept}")->json('data.content.sections.0.columns.0.elements'), 'type'));

        $this->actingAsUser($this->staff(['storefront.view', 'storefront.manage']));
        $left = $this->duplicate($source, ['title' => 'Left out'])->assertCreated();
        $this->assertSame([['type' => 'custom_html', 'count' => 1]], $left->json('data.dropped_elements'));
        $elements = $this->getJson(self::DOCS.'/'.$left->json('data.document.id'))->assertOk()->json('data.content.sections.0.columns.0.elements');
        $this->assertSame(['heading'], array_column($elements, 'type'));
    }

    public function test_duplicating_a_popup_needs_storefront_manage_and_stays_in_the_store(): void
    {
        $source = $this->popup();
        $count = DB::table('builder_documents')->where('kind', 'popup')->count();

        $this->actingAsUser($this->staff(['storefront.view']));
        $this->duplicate($source, ['title' => 'X'])->assertForbidden();

        $this->openStore('Other Shop', 'other.test');
        $this->duplicate($source, ['title' => 'X'])->assertNotFound();
        $this->assertSame($count, DB::table('builder_documents')->where('kind', 'popup')->count());
    }
}
