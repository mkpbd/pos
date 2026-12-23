<?php

namespace App\Modules\Media\Tests\Feature;

use App\Modules\Shared\Application\Contracts\StorefrontContentVersion;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\Role;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * MF1: media folders (one level) — create / rename / delete, filing pictures (upload, move,
 * edited copies), listing by folder, counts, tenant isolation and permissions.
 */
class MediaFoldersMf1Test extends TestCase
{
    use InteractsWithTenancy, RefreshDatabase;

    private const FOLDERS = '/api/v1/media/folders';

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('public');
    }

    private function upload(string $name, int $size, ?string $folder = null): string
    {
        return $this->post('/api/v1/media', array_filter(['file' => UploadedFile::fake()->image($name, $size, $size), 'folder_id' => $folder]), $this->spaHeaders())
            ->assertCreated()->json('data.id');
    }

    public function test_folders_are_created_renamed_and_deleted_with_unique_names_and_audit(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $this->actingAsUser($admin);

        $eid = $this->postJson(self::FOLDERS, ['name' => '  Eid   sale '])->assertCreated()
            ->assertJsonPath('data.name', 'Eid sale')->assertJsonPath('data.media_count', 0)->json('data.id');
        $this->assertDatabaseHas('audit_logs', ['action' => 'media.folder_created', 'subject_id' => $eid]);

        // Unique ignoring case; blank and too long names refused.
        $this->postJson(self::FOLDERS, ['name' => 'EID SALE'])->assertStatus(409)->assertJsonPath('error.code', 'MEDIA_FOLDER_EXISTS');
        $this->postJson(self::FOLDERS, ['name' => '   '])->assertStatus(422);
        $this->postJson(self::FOLDERS, ['name' => str_repeat('a', 61)])->assertStatus(422)->assertJsonPath('error.code', 'MEDIA_FOLDER_NAME');
        $banners = $this->postJson(self::FOLDERS, ['name' => 'banners'])->assertCreated()->json('data.id');

        // Listed by name ignoring case.
        $this->getJson(self::FOLDERS)->assertOk()
            ->assertJsonPath('data.0.name', 'banners')->assertJsonPath('data.1.name', 'Eid sale')
            ->assertJsonPath('meta.unfiled_count', 0)->assertJsonPath('meta.total_count', 0);

        // Rename: its own name in another case is fine; another folder's name is not.
        $this->patchJson(self::FOLDERS."/{$banners}", ['name' => 'Banners'])->assertOk()->assertJsonPath('data.name', 'Banners');
        $this->patchJson(self::FOLDERS."/{$banners}", ['name' => 'eid Sale'])->assertStatus(409);
        $this->assertDatabaseHas('audit_logs', ['action' => 'media.folder_renamed', 'subject_id' => $banners]);

        // Deleting a folder keeps its pictures (unfiled).
        $picture = $this->upload('hero.png', 80, $eid);
        $this->deleteJson(self::FOLDERS."/{$eid}")->assertNoContent();
        $this->assertDatabaseMissing('media_folders', ['id' => $eid]);
        $this->assertDatabaseHas('media', ['id' => $picture, 'folder_id' => null]);
        $this->getJson('/api/v1/media')->assertJsonPath('data.0.folder_id', null);
        $this->assertDatabaseHas('audit_logs', ['action' => 'media.folder_deleted', 'subject_id' => $eid]);
    }

    public function test_pictures_are_filed_on_upload_by_moving_and_with_edited_copies_and_listed_by_folder(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $eid = $this->postJson(self::FOLDERS, ['name' => 'Eid'])->json('data.id');
        $logos = $this->postJson(self::FOLDERS, ['name' => 'Logos'])->json('data.id');

        $a = $this->upload('a.png', 60, $eid);
        $b = $this->upload('b.png', 70);
        $c = $this->upload('c.png', 90);
        $this->getJson('/api/v1/media')->assertJsonPath('data.0.folder_id', null)->assertJsonCount(3, 'data');
        $this->getJson("/api/v1/media?folder={$eid}")->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $a);
        $this->getJson('/api/v1/media?folder=none')->assertOk()->assertJsonCount(2, 'data');

        // Moving to a folder does not change what shoppers see: no storefront cache bump.
        $version = app(StorefrontContentVersion::class)->current($org->id);
        $this->postJson('/api/v1/media/move', ['ids' => [$a, $b, $c], 'folder_id' => $logos])->assertOk()->assertJsonPath('data.moved', 3);
        $this->postJson('/api/v1/media/move', ['ids' => [$b], 'folder_id' => $logos])->assertOk()->assertJsonPath('data.moved', 0);
        $this->assertSame($version, app(StorefrontContentVersion::class)->current($org->id));
        $this->assertDatabaseHas('audit_logs', ['action' => 'media.moved', 'subject_id' => $a]);
        $this->getJson(self::FOLDERS)->assertJsonPath('data.0.name', 'Eid')->assertJsonPath('data.0.media_count', 0)
            ->assertJsonPath('data.1.media_count', 3)->assertJsonPath('meta.unfiled_count', 0)->assertJsonPath('meta.total_count', 3);

        // Out of every folder.
        $this->postJson('/api/v1/media/move', ['ids' => [$c], 'folder_id' => null])->assertOk()->assertJsonPath('data.moved', 1);
        $this->getJson('/api/v1/media?folder=none')->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $c);

        // An edited copy goes in the original's folder.
        $copy = $this->postJson("/api/v1/media/{$a}/edit", ['rotate' => 90])->assertCreated()->json('data.id');
        $this->assertDatabaseHas('media', ['id' => $copy, 'folder_id' => $logos]);

        // Bad input.
        $this->getJson('/api/v1/media?folder=not-a-uuid')->assertStatus(422);
        $this->getJson('/api/v1/media?folder=019b0000-0000-7000-8000-000000000000')->assertStatus(422);
        $this->postJson('/api/v1/media/move', ['ids' => [$a], 'folder_id' => '019b0000-0000-7000-8000-000000000000'])->assertStatus(422);
        $this->postJson('/api/v1/media/move', ['ids' => [$a, '019b0000-0000-7000-8000-000000000001'], 'folder_id' => null])->assertStatus(422);
        $this->postJson('/api/v1/media/move', ['ids' => [$a]])->assertStatus(422);
        $this->postJson('/api/v1/media/move', ['ids' => [], 'folder_id' => null])->assertStatus(422);
        $this->postJson('/api/v1/media/move', ['ids' => [$a, $a], 'folder_id' => null])->assertStatus(422);
        $this->post('/api/v1/media', ['file' => UploadedFile::fake()->image('d.png', 40, 40), 'folder_id' => '019b0000-0000-7000-8000-000000000000'], $this->spaHeaders())->assertStatus(422);
        $this->assertDatabaseHas('media', ['id' => $a, 'folder_id' => $logos]);
    }

    public function test_folders_stay_inside_the_organization_and_need_the_right_permission(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        ['admin' => $otherAdmin] = $this->provisionTenant('Other Shop');

        $this->actingAsUser($otherAdmin);
        $foreignFolder = $this->postJson(self::FOLDERS, ['name' => 'Eid'])->assertCreated()->json('data.id');
        $foreignPicture = $this->upload('x.png', 50);

        $this->actingAsUser($admin);
        // Same name in another organization is fine; theirs are invisible.
        $mine = $this->postJson(self::FOLDERS, ['name' => 'Eid'])->assertCreated()->json('data.id');
        $this->getJson(self::FOLDERS)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $mine);
        $this->patchJson(self::FOLDERS."/{$foreignFolder}", ['name' => 'Mine'])->assertNotFound();
        $this->deleteJson(self::FOLDERS."/{$foreignFolder}")->assertNotFound();
        $this->getJson("/api/v1/media?folder={$foreignFolder}")->assertStatus(422);
        $picture = $this->upload('y.png', 60);
        $this->postJson('/api/v1/media/move', ['ids' => [$picture], 'folder_id' => $foreignFolder])->assertStatus(422);
        $this->postJson('/api/v1/media/move', ['ids' => [$foreignPicture], 'folder_id' => $mine])->assertStatus(422);
        $this->assertDatabaseHas('media', ['id' => $foreignPicture, 'folder_id' => null]);

        // Editors that embed the picker may list folders and filter, not change them.
        $role = $this->inTenant($org, function () {
            $role = Role::query()->create(['name' => 'Store editor']);
            $role->permissions()->sync(['storefront.manage']);

            return $role;
        });
        $this->actingAsUser($this->createUserWithRole($org, $role));
        $this->getJson(self::FOLDERS)->assertOk()->assertJsonCount(1, 'data');
        $this->getJson("/api/v1/media?folder={$mine}")->assertOk();
        $this->postJson(self::FOLDERS, ['name' => 'New'])->assertForbidden();
        $this->patchJson(self::FOLDERS."/{$mine}", ['name' => 'New'])->assertForbidden();
        $this->deleteJson(self::FOLDERS."/{$mine}")->assertForbidden();
        $this->postJson('/api/v1/media/move', ['ids' => [$picture], 'folder_id' => $mine])->assertForbidden();

        $this->actingAsUser($this->createUserWithRole($org, SystemRole::Cashier));
        $this->getJson(self::FOLDERS)->assertForbidden();
    }
}
