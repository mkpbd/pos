<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * U3 (editor items): names and locks stay in the draft and are never sent to visitors; laptop,
 * pressed and disabled values are published.
 */
class StoreBuilderU3Test extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    private const HOME = 'http://berry.test/api/v1/store/builder/pages/home';

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('public');
        Storage::fake((string) config('media.disk'));
        $this->openStore('Berry Kids', 'berry.test');
    }

    public function test_names_and_locks_stay_with_the_editor_and_new_styles_are_published(): void
    {
        $style = [
            'base' => ['effects' => ['pressed' => ['transform' => 'down'], 'disabled' => ['opacity' => 0.5]]],
            'laptop' => ['typography' => ['size' => '18px']],
        ];
        $button = ['id' => 'e_b', 'type' => 'button', 'props' => ['label' => 'Go', 'link' => ['type' => 'url', 'url' => '/shop']]];
        $content = ['schema_version' => 1, 'sections' => [[
            'id' => 's_a', 'type' => 'section', 'name' => 'Secret section', 'locked' => true,
            'columns' => [['id' => 'c_a', 'width' => ['base' => 50, 'laptop' => 60], 'name' => 'Secret column', 'locked' => true, 'elements' => [
                ['id' => 'e_r', 'type' => 'inner_row', 'name' => 'Secret row', 'props' => [], 'columns' => [
                    ['id' => 'c_i', 'width' => ['base' => 100], 'name' => 'Secret inner', 'elements' => [
                        $button + ['name' => 'Secret button', 'locked' => true, 'style' => $style],
                    ]],
                ]],
            ]]],
        ]]];

        $home = $this->postJson(self::DOCS, ['kind' => 'page', 'key' => 'home', 'title' => 'Home'])->assertCreated()->json('data.id');
        $revision = $this->getJson(self::DOCS."/{$home}")->assertOk()->json('data.draft_revision');
        $saved = $this->putJson(self::DOCS."/{$home}/draft", ['revision' => $revision, 'content' => $content])->assertOk();
        $saved->assertJsonPath('data.content.sections.0.name', 'Secret section')
            ->assertJsonPath('data.content.sections.0.columns.0.locked', true)
            ->assertJsonPath('data.content.sections.0.columns.0.elements.0.columns.0.elements.0.name', 'Secret button');

        // Neither the editor's own drawing of the page nor the published page carries them.
        $draft = $this->getJson(self::DOCS."/{$home}/render")->assertOk();
        $this->postJson(self::DOCS."/{$home}/publish")->assertOk();
        $live = $this->getJson(self::HOME)->assertOk();
        foreach ([$draft, $live] as $response) {
            $this->assertStringNotContainsString('Secret', $response->getContent());
            $this->assertStringNotContainsString('"locked"', $response->getContent());
        }

        $column = $live->json('data.sections.0.columns.0');
        $this->assertEquals(['base' => 50, 'laptop' => 60], $column['width']);
        $this->assertEquals($style, $column['elements'][0]['columns'][0]['elements'][0]['style']);
    }
}
