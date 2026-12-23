<?php

namespace App\Modules\Media\Application\Actions;

use App\Modules\Media\Infrastructure\Models\Media;
use App\Modules\Media\Infrastructure\Models\MediaFolder;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

/**
 * MF1: create, rename and delete media folders (one level). Names are trimmed, 1–60 characters,
 * unique per organization ignoring case (also enforced by a unique index). Deleting a folder
 * keeps its pictures: they become unfiled (FK SET NULL). Every change is audited.
 */
class ManageMediaFolders
{
    public const NAME_MAX = 60;

    /** Enough for any real library; stops runaway scripts. */
    public const LIMIT = 200;

    public function __construct(private readonly AuditTrail $audit) {}

    public function create(string $name): MediaFolder
    {
        $name = $this->name($name);

        return $this->unique(fn () => DB::transaction(function () use ($name) {
            if (MediaFolder::query()->count() >= self::LIMIT) {
                throw new BusinessRuleViolation('MEDIA_FOLDER_LIMIT', 'You have reached the limit of '.self::LIMIT.' folders.', ['max' => self::LIMIT]);
            }
            $this->assertFree($name);
            $folder = MediaFolder::query()->create(['name' => $name]);
            $this->audit->record('media.folder_created', $folder, new: ['name' => $name]);

            return $folder;
        }));
    }

    public function rename(MediaFolder $folder, string $name): MediaFolder
    {
        $name = $this->name($name);
        if ($name === $folder->name) {
            return $folder;
        }

        return $this->unique(fn () => DB::transaction(function () use ($folder, $name) {
            $this->assertFree($name, $folder->id);
            $old = $folder->name;
            $folder->update(['name' => $name]);
            $this->audit->record('media.folder_renamed', $folder, ['name' => $old], ['name' => $name]);

            return $folder;
        }));
    }

    public function delete(MediaFolder $folder): void
    {
        DB::transaction(function () use ($folder) {
            $count = Media::query()->where('folder_id', $folder->id)->count();
            $folder->delete();
            $this->audit->record('media.folder_deleted', $folder, ['name' => $folder->name, 'media_count' => $count]);
        });
    }

    private function name(string $name): string
    {
        $name = trim(preg_replace('/\s+/u', ' ', $name) ?? '');
        if ($name === '' || mb_strlen($name) > self::NAME_MAX) {
            throw new BusinessRuleViolation('MEDIA_FOLDER_NAME', 'Give the folder a name of 1–'.self::NAME_MAX.' characters.', ['max' => self::NAME_MAX]);
        }

        return $name;
    }

    private function assertFree(string $name, ?string $except = null): void
    {
        $taken = MediaFolder::query()
            ->whereRaw('lower(name) = lower(?)', [$name])
            ->when($except !== null, fn ($query) => $query->whereKeyNot($except))
            ->exists();
        if ($taken) {
            $this->exists();
        }
    }

    /**
     * Two people creating the same name at once: the unique index decides.
     *
     * @template T
     *
     * @param  callable(): T  $write
     * @return T
     */
    private function unique(callable $write): mixed
    {
        try {
            return $write();
        } catch (UniqueConstraintViolationException) {
            $this->exists();
        }
    }

    private function exists(): never
    {
        throw new BusinessRuleViolation('MEDIA_FOLDER_EXISTS', 'A folder with this name already exists.', status: 409);
    }
}
