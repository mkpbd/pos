<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Domain\Builder\ElementRegistry;
use App\Modules\Storefront\Domain\Builder\InvalidBuilderDocument;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * RP: the image element's optional phone picture (`mobile_media_id`) — kept only when set,
 * checked like the main picture (format and organization), part of the render payload's media,
 * and refused when it belongs to another store.
 */
class StoreBuilderPhonePictureTest extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    private const STORE = 'http://berry.test/api/v1/store';

    private const P = 'sections.0.columns.0.elements.0.props';

    /** @var array<string, mixed> */
    private array $t;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('public');
        Queue::fake();
        $this->t = $this->openStore('Berry Kids', 'berry.test');
    }

    private function image(string $name = 'photo.jpg'): string
    {
        return $this->post('/api/v1/media', ['file' => UploadedFile::fake()->image($name, 1200, 800)], $this->spaHeaders())->assertSuccessful()->json('data.id');
    }

    /**
     * @param  array<string, mixed>  $props
     * @return array<string, mixed>
     */
    private function document(array $props): array
    {
        return ['schema_version' => 1, 'sections' => [[
            'id' => 's_main', 'type' => 'section',
            'columns' => [['id' => 'c_main', 'width' => ['base' => 100], 'elements' => [['id' => 'e_photo', 'type' => 'image', 'props' => $props]]]],
        ]]];
    }

    /**
     * @param  array<string, mixed>  $props
     */
    private function saveDraft(string $id, array $props): TestResponse
    {
        $revision = $this->getJson(self::DOCS."/{$id}")->assertOk()->json('data.draft_revision');

        return $this->putJson(self::DOCS."/{$id}/draft", ['revision' => $revision, 'content' => $this->document($props)]);
    }

    public function test_the_schema_keeps_a_phone_picture_only_when_one_is_chosen(): void
    {
        $id = '01A1C9D9-0000-7000-8000-0000000000AB';
        $props = fn (array $document) => BuilderDocumentSchema::normalize($document)['sections'][0]['columns'][0]['elements'][0]['props'];

        $this->assertSame(['mobile_media_id' => strtolower($id)], array_intersect_key($props($this->document(['mobile_media_id' => $id])), ['mobile_media_id' => true]));
        // Empty (missing or null): not stored, so the defaults and older documents round-trip.
        $this->assertSame(ElementRegistry::defaults('image'), $props($this->document(['mobile_media_id' => null])));
        $this->assertArrayNotHasKey('mobile_media_id', ElementRegistry::defaults('image'));
        $normalized = BuilderDocumentSchema::normalize($this->document(['mobile_media_id' => $id]));
        $this->assertSame($normalized, BuilderDocumentSchema::normalize($normalized));

        foreach (['not-a-uuid', 12, ['x']] as $bad) {
            try {
                BuilderDocumentSchema::normalize($this->document(['mobile_media_id' => $bad]));
                $this->fail('A bad phone picture was accepted.');
            } catch (InvalidBuilderDocument $e) {
                $this->assertSame([self::P.'.mobile_media_id'], array_column($e->errors, 'path'));
                $this->assertSame('e_photo', $e->errors[0]['node_id']);
            }
        }

        $this->assertSame(['a', 'b'], ElementRegistry::mediaIds('image', ['media_id' => 'a', 'mobile_media_id' => 'b']));
        $this->assertSame(['a'], ElementRegistry::mediaIds('image', ['media_id' => 'a', 'mobile_media_id' => 'a']));
    }

    public function test_the_phone_picture_is_in_the_page_media_and_the_canvas_media(): void
    {
        $photo = $this->image('wide.jpg');
        $phone = $this->image('tall.jpg');
        $home = $this->postJson(self::DOCS, ['kind' => 'page', 'key' => 'home', 'title' => 'Home', 'from' => 'blank'])->assertCreated()->json('data.id');

        $saved = $this->saveDraft($home, ['media_id' => $photo, 'mobile_media_id' => $phone, 'alt' => 'Jars'])->assertOk()->json('data.content');
        $this->assertSame($phone, $saved['sections'][0]['columns'][0]['elements'][0]['props']['mobile_media_id']);

        // The draft render (the editor canvas) and the published page both carry both pictures.
        $draft = $this->getJson(self::DOCS."/{$home}/render")->assertOk()->json('data');
        $this->assertArrayHasKey($photo, $draft['media']);
        $this->assertArrayHasKey($phone, $draft['media']);
        $this->postJson(self::DOCS."/{$home}/publish")->assertOk();
        $this->app['auth']->forgetGuards();
        $page = $this->getJson(self::STORE.'/builder/pages/home')->assertOk()->json('data');
        $this->assertSame($phone, $page['sections'][0]['columns'][0]['elements'][0]['props']['mobile_media_id']);
        foreach ([$photo, $phone] as $id) {
            $this->assertArrayHasKey($id, $page['media']);
            $this->assertIsString($page['media'][$id]['url']);
            $this->assertIsInt($page['media'][$id]['width']);
        }

        // Clearing it drops the key again.
        $this->actingAsUser($this->t['admin']);
        $cleared = $this->saveDraft($home, ['media_id' => $photo, 'mobile_media_id' => null])->assertOk()->json('data.content');
        $this->assertArrayNotHasKey('mobile_media_id', $cleared['sections'][0]['columns'][0]['elements'][0]['props']);

        // A picture the page uses cannot be deleted (it stays in the published version).
        $this->deleteJson("/api/v1/media/{$phone}")->assertUnprocessable()->assertJsonPath('error.code', 'IN_USE');
    }

    public function test_another_stores_picture_is_refused_as_the_phone_picture(): void
    {
        $this->openStore('Mango Mart', 'mango.test');
        $theirPhoto = $this->image('theirs.jpg');

        $this->actingAsUser($this->t['admin']);
        $mine = $this->image('mine.jpg');
        $home = $this->postJson(self::DOCS, ['kind' => 'page', 'key' => 'home', 'title' => 'Home', 'from' => 'blank'])->assertCreated()->json('data.id');

        $errors = $this->saveDraft($home, ['media_id' => $mine, 'mobile_media_id' => $theirPhoto])
            ->assertUnprocessable()->assertJsonPath('error.code', 'DOCUMENT_INVALID')->json('error.details.errors');
        $this->assertCount(1, $errors);
        $this->assertSame([self::P.'.mobile_media_id', 'MEDIA_NOT_FOUND', [$theirPhoto]], [$errors[0]['path'], $errors[0]['code'], $errors[0]['ids']]);

        // The canvas resolver never hands out their picture either.
        $resolved = $this->postJson('/api/v1/storefront/builder/resolve', ['media_ids' => [$mine, $theirPhoto]])->assertOk()->json('data');
        $this->assertArrayHasKey($mine, $resolved['media']);
        $this->assertArrayNotHasKey($theirPhoto, $resolved['media']);
    }
}
