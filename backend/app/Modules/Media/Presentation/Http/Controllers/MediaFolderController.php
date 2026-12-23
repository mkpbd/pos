<?php

namespace App\Modules\Media\Presentation\Http\Controllers;

use App\Modules\Media\Application\Actions\ManageMediaFolders;
use App\Modules\Media\Infrastructure\Models\Media;
use App\Modules\Media\Infrastructure\Models\MediaFolder;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * MF1: folders of the media library (one level).
 */
class MediaFolderController
{
    /**
     * List folders
     *
     * Every folder of the organization, by name, with how many pictures it holds, plus how
     * many pictures are in no folder (`meta.unfiled_count`) and in all (`meta.total_count`).
     */
    public function index(): JsonResponse
    {
        $folders = MediaFolder::query()->withCount('media')->orderByRaw('lower(name)')->get();
        $counts = Media::query()
            ->selectRaw('count(*) as total, count(*) filter (where folder_id is null) as unfiled')
            ->first();

        return ApiResponse::success(
            $folders->map(fn (MediaFolder $f) => self::present($f))->all(),
            meta: ['unfiled_count' => (int) ($counts->unfiled ?? 0), 'total_count' => (int) ($counts->total ?? 0)],
        );
    }

    /**
     * Create a folder
     *
     * `{name}` (1–60 characters, unique ignoring case) → 201 `{id, name, media_count}`.
     * 409 `MEDIA_FOLDER_EXISTS`; 422 `MEDIA_FOLDER_NAME`, `MEDIA_FOLDER_LIMIT` (200 folders).
     */
    public function store(Request $request, ManageMediaFolders $folders): JsonResponse
    {
        $data = $request->validate(['name' => ['required', 'string', 'max:200']]);

        return ApiResponse::created(self::present($folders->create($data['name'])));
    }

    /**
     * Rename a folder
     */
    public function update(Request $request, MediaFolder $folder, ManageMediaFolders $folders): JsonResponse
    {
        $data = $request->validate(['name' => ['required', 'string', 'max:200']]);
        $folder = $folders->rename($folder, $data['name']);
        $folder->loadCount('media');

        return ApiResponse::success(self::present($folder));
    }

    /**
     * Delete a folder
     *
     * Its pictures are kept and become unfiled.
     */
    public function destroy(MediaFolder $folder, ManageMediaFolders $folders): JsonResponse
    {
        $folders->delete($folder);

        return ApiResponse::noContent();
    }

    /**
     * @return array{id: string, name: string, media_count: int}
     */
    private static function present(MediaFolder $folder): array
    {
        return ['id' => $folder->id, 'name' => $folder->name, 'media_count' => (int) ($folder->media_count ?? 0)];
    }
}
