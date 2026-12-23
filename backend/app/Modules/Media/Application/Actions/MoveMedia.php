<?php

namespace App\Modules\Media\Application\Actions;

use App\Modules\Media\Infrastructure\Models\Media;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * MF1: files pictures in a folder (or takes them out with `null`). The folder is already checked
 * to belong to the organization; every id must be one of its pictures. Only pictures that
 * actually move are written and audited (`media.moved`, old and new `folder_id`).
 */
class MoveMedia
{
    public const MAX = 100;

    public function __construct(private readonly AuditTrail $audit) {}

    /**
     * @param  list<string>  $ids  validated uuids, distinct
     * @return int how many moved
     */
    public function __invoke(array $ids, ?string $folderId): int
    {
        return DB::transaction(function () use ($ids, $folderId) {
            $media = Media::query()->whereIn('id', $ids)->lockForUpdate()->get();
            if ($media->count() !== count($ids)) {
                throw ValidationException::withMessages(['ids' => 'Some of these pictures no longer exist. Reload the library and try again.']);
            }

            $moved = 0;
            foreach ($media as $item) {
                if ($item->folder_id === $folderId) {
                    continue;
                }
                $old = $item->folder_id;
                $item->folder_id = $folderId;
                $item->save();
                $this->audit->record('media.moved', $item, ['folder_id' => $old], ['folder_id' => $folderId]);
                $moved++;
            }

            return $moved;
        });
    }
}
