<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Application\Contracts\StorefrontContentVersion;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Storefront\Domain\Builder\AppStyleSchema;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * U7: the admin styles — draft, publish, versions, what the session carries, colours nobody could
 * read, permissions, isolation, and that the store and its builder know nothing of them.
 */
class AppStylesU7Test extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const URL = '/api/v1/app-styles';

    /** @var array<string, mixed> */
    private array $t;

    protected function setUp(): void
    {
        parent::setUp();
        $this->t = $this->openStore('Berry Kids', 'berry.test');
    }

    /**
     * @param  array<string, mixed>  $change
     * @return array<string, mixed>
     */
    private function styles(array $change = []): array
    {
        return array_replace_recursive(AppStyleSchema::defaults(), $change);
    }

    /**
     * @param  array<string, mixed>  $change
     */
    private function save(int $revision, array $change): TestResponse
    {
        return $this->putJson(self::URL.'/draft', ['revision' => $revision, 'settings' => $this->styles($change)]);
    }

    private function live(): mixed
    {
        return $this->getJson('/api/v1/auth/me')->assertOk()->json('data.app_styles');
    }

    /** @param  list<string>  $permissions */
    private function staff(array $permissions): User
    {
        return $this->createUserWithRole($this->t['organization'], $this->inTenant($this->t['organization'], function () use ($permissions) {
            $role = Role::query()->create(['name' => 'Designer '.Str::random(4)]);
            $role->permissions()->sync($permissions);

            return $role;
        }));
    }

    public function test_a_draft_shows_to_nobody_until_it_is_published(): void
    {
        $this->getJson(self::URL)->assertOk()->assertJsonPath('data.draft_revision', 0)->assertJsonPath('data.published', null)
            ->assertJsonPath('data.has_unpublished_changes', false)->assertJsonPath('data.settings', AppStyleSchema::defaults());
        $this->assertSame(0, DB::table('builder_documents')->where('kind', 'app_styles')->count());

        $this->save(0, ['light' => ['primary' => '#0F766E'], 'radius' => 8, 'font' => 'poppins', 'table' => ['rows' => 'striped']])->assertOk()
            ->assertJsonPath('data.draft_revision', 1)->assertJsonPath('data.has_unpublished_changes', true)->assertJsonPath('data.settings.light.primary', '#0f766e');
        $this->assertNull($this->live());

        $this->postJson(self::URL.'/publish', ['revision' => 1])->assertOk()->assertJsonPath('data.published.number', 1)->assertJsonPath('data.has_unpublished_changes', false);
        $this->assertSame($this->styles(['light' => ['primary' => '#0f766e'], 'radius' => 8, 'font' => 'poppins', 'table' => ['rows' => 'striped']]), $this->live());
        $this->assertDatabaseHas('audit_logs', ['action' => 'storefront.app_styles_published']);

        // The same again (a second click) makes no second version.
        $this->postJson(self::URL.'/publish', ['revision' => 1])->assertOk()->assertJsonPath('data.published.number', 1);
        $this->assertCount(1, $this->getJson(self::URL.'/versions')->assertOk()->json('data'));
    }

    public function test_changes_are_dropped_and_versions_come_back(): void
    {
        $this->save(0, ['radius' => 12])->assertOk();
        $this->postJson(self::URL.'/publish', ['revision' => 1])->assertOk();
        $first = $this->getJson(self::URL.'/versions')->json('data.0.id');

        $this->save(1, ['radius' => 0])->assertOk();
        $this->postJson(self::URL.'/discard', ['revision' => 2])->assertOk()->assertJsonPath('data.settings.radius', 12)->assertJsonPath('data.has_unpublished_changes', false);

        // Back to the look as built: published as any other, and the session carries nothing.
        $this->save(3, [])->assertOk();
        $this->postJson(self::URL.'/publish', ['revision' => 4])->assertOk()->assertJsonPath('data.published.number', 2);
        $this->assertNull($this->live());

        $this->postJson(self::URL."/versions/{$first}/restore", ['revision' => 4])->assertOk()->assertJsonPath('data.settings.radius', 12)->assertJsonPath('data.has_unpublished_changes', true);
        $this->assertNull($this->live());
    }

    public function test_an_old_draft_does_not_overwrite_a_newer_one(): void
    {
        $this->save(0, ['radius' => 12])->assertOk();
        $this->save(0, ['radius' => 0])->assertConflict()->assertJsonPath('error.code', 'DRAFT_CONFLICT')->assertJsonPath('error.details.revision', 1);
        $this->postJson(self::URL.'/publish', ['revision' => 0])->assertConflict();
        $this->postJson(self::URL.'/discard', ['revision' => 0])->assertConflict();
        $this->getJson(self::URL)->assertJsonPath('data.settings.radius', 12);
    }

    /** @return array<string, array{array<string, mixed>, string}> */
    public static function wrong(): array
    {
        return [
            'not a colour' => [['light' => ['primary' => 'red;}body{display:none']], 'settings.light.primary'],
            'a colour and more' => [['dark' => ['text' => '#ffffff;color:red']], 'settings.dark.text'],
            'an unknown font' => [['font' => 'https://example.com/a.woff2'], 'settings.font'],
            'corners not offered' => [['radius' => 40], 'settings.radius'],
            'an unknown look' => [['button' => ['look' => 'neon']], 'settings.button.look'],
            'more than the document has' => [['light' => ['success' => '#ffffff']], 'settings.light'],
            'a group it does not have' => [['css' => 'body{}'], 'settings'],
        ];
    }

    /** @param  array<string, mixed>  $change */
    #[DataProvider('wrong')]
    public function test_only_the_choices_offered_are_taken(array $change, string $field): void
    {
        $answer = $this->save(0, $change)->assertUnprocessable()->assertJsonPath('error.code', 'VALIDATION_FAILED');
        $this->assertStringContainsString($field, json_encode($answer->json('error')));
    }

    public function test_a_key_left_out_is_refused(): void
    {
        $settings = AppStyleSchema::defaults();
        unset($settings['font']);
        $this->putJson(self::URL.'/draft', ['revision' => 0, 'settings' => $settings])->assertUnprocessable();
    }

    /** @return array<string, array{array<string, mixed>, array<string, string>}> */
    public static function colours(): array
    {
        return [
            'any main colour will do' => [['light' => ['primary' => '#ffff00', 'topbar' => '#ffffff', 'menu' => '#000000']], []],
            'grey on white' => [['light' => ['text' => '#999999']], ['light.text' => 'unreadable']],
            'read on the card but not on the page' => [['light' => ['text' => '#757575', 'canvas' => '#e8e8e8']], ['light.text' => 'unreadable']],
            'a dark page in the light look' => [['light' => ['canvas' => '#222222', 'text' => '#ffffff']], ['light.canvas' => 'too_dark', 'light.text' => 'unreadable']],
            'a light card in the dark look' => [['dark' => ['surface' => '#ffffff']], ['dark.surface' => 'too_light']],
            'a dark blue look' => [['dark' => ['canvas' => '#0b1220', 'surface' => '#111a2e', 'text' => '#c9d4e8', 'heading' => '#ffffff']], []],
        ];
    }

    /**
     * @param  array<string, mixed>  $change
     * @param  array<string, string>  $problems
     */
    #[DataProvider('colours')]
    public function test_styles_nobody_could_read_do_not_go_live(array $change, array $problems): void
    {
        $this->save(0, $change)->assertOk();
        $answer = $this->postJson(self::URL.'/publish', ['revision' => 1]);
        if ($problems === []) {
            $answer->assertOk();

            return;
        }
        $answer->assertUnprocessable()->assertJsonPath('error.code', 'STYLE_UNREADABLE');
        $this->assertEquals($problems, $answer->json('error.details.problems'));
        $this->assertNull($this->live());
    }

    public function test_who_may_do_what(): void
    {
        $this->actingAsUser($this->staff(['app_design.manage']));
        $this->save(0, ['radius' => 12])->assertOk();
        $this->postJson(self::URL.'/publish', ['revision' => 1])->assertForbidden();

        // The store's rights are not the application's.
        $this->actingAsUser($this->staff(['storefront.view', 'storefront.manage', 'storefront.publish', 'app_design.publish']));
        $this->getJson(self::URL)->assertForbidden();
        $this->save(1, [])->assertForbidden();
        $this->postJson(self::URL.'/publish', ['revision' => 1])->assertForbidden();
    }

    public function test_everybody_of_the_organization_wears_them_and_nobody_else(): void
    {
        $this->save(0, ['radius' => 12])->assertOk();
        $this->postJson(self::URL.'/publish', ['revision' => 1])->assertOk();
        $version = $this->getJson(self::URL.'/versions')->json('data.0.id');
        $this->actingAsUser($this->staff([]));
        $this->assertSame(12, $this->live()['radius']);

        $this->openStore('Other Shop', 'other.test');
        $this->assertNull($this->live());
        $this->getJson(self::URL)->assertOk()->assertJsonPath('data.settings', AppStyleSchema::defaults());
        $this->save(0, ['radius' => 0])->assertOk();
        $this->postJson(self::URL."/versions/{$version}/restore", ['revision' => 1])->assertNotFound();
    }

    public function test_the_store_and_its_builder_know_nothing_of_them(): void
    {
        $organization = $this->t['organization']->id;
        $before = app(StorefrontContentVersion::class)->current($organization);
        $this->save(0, ['radius' => 12])->assertOk();
        $this->postJson(self::URL.'/publish', ['revision' => 1])->assertOk();
        $this->assertSame($before, app(StorefrontContentVersion::class)->current($organization));

        $id = DB::table('builder_documents')->where('kind', 'app_styles')->value('id');
        $this->getJson("/api/v1/storefront/builder/documents/{$id}")->assertNotFound();
        $this->deleteJson("/api/v1/storefront/builder/documents/{$id}")->assertNotFound();
        $this->assertStringNotContainsString($id, $this->getJson('/api/v1/storefront/builder/documents')->assertOk()->content());
    }

    public function test_the_server_switch_turns_them_off(): void
    {
        $this->save(0, ['radius' => 12])->assertOk();
        $this->postJson(self::URL.'/publish', ['revision' => 1])->assertOk();
        config(['storefront.app_designs' => false]);
        $this->assertNull($this->live());
        $this->getJson(self::URL)->assertNotFound()->assertJsonPath('error.code', 'APP_DESIGNS_OFF');
    }
}
