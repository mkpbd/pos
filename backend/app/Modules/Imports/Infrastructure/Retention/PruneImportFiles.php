<?php

namespace App\Modules\Imports\Infrastructure\Retention;

use App\Modules\Imports\Domain\ImportStatus;
use App\Modules\Imports\Infrastructure\Models\Import;
use App\Modules\Shared\Application\Contracts\RetentionTask;
use Illuminate\Support\Facades\Storage;

/**
 * ST1: deletes the uploaded file of imports that finished (completed, failed or cancelled) more
 * than `pos.retention.import_files` days ago (POS_RETAIN_IMPORT_FILES_DAYS, default 30); the
 * import's history row and its stored errors stay. Runs inside `pos:prune-records`.
 *
 * IE-04: an import checked (`validated`) more than those days ago and never run nor cancelled is
 * closed first — status `cancelled` with a message — and its file deleted with the others.
 * Conditional on the status, so an import started meanwhile is left alone.
 */
final class PruneImportFiles implements RetentionTask
{
    public function name(): string
    {
        return 'import_files';
    }

    public function prune(bool $dryRun): ?int
    {
        $days = config('pos.retention.import_files');
        if ($days === null || $days === '' || ! is_numeric($days) || (int) $days <= 0) {
            return null;
        }

        $cutoff = now()->subDays((int) $days);
        $query = Import::query()->withoutGlobalScopes()
            ->whereNotNull('finished_at')
            ->where('finished_at', '<', $cutoff)
            ->whereNull('file_deleted_at');
        $abandoned = Import::query()->withoutGlobalScopes()
            ->where('status', ImportStatus::Validated->value)
            ->where('validated_at', '<', $cutoff);

        if ($dryRun) {
            return $query->count() + $abandoned->count();
        }

        $disk = Storage::disk(config('pos.imports.disk', 'local'));
        $deleted = 0;
        $abandoned->orderBy('id')->chunkById(500, function ($imports) use ($disk, $days, &$deleted) {
            foreach ($imports as $import) {
                /** @var Import $import */
                $closed = Import::query()->withoutGlobalScopes()->whereKey($import->id)
                    ->where('status', ImportStatus::Validated->value)
                    ->update([
                        'status' => ImportStatus::Cancelled->value,
                        'message' => "Not run within {$days} days of the check; upload the file again to import it.",
                        'finished_at' => now(),
                        'file_deleted_at' => now(),
                        'updated_at' => now(),
                    ]);
                if ($closed === 1) {
                    $disk->delete($import->filePath());
                    $deleted++;
                }
            }
        });

        $query->orderBy('id')->chunkById(500, function ($imports) use ($disk, &$deleted) {
            foreach ($imports as $import) {
                /** @var Import $import */
                $disk->delete($import->filePath());
                Import::query()->withoutGlobalScopes()->whereKey($import->id)->update(['file_deleted_at' => now()]);
                $deleted++;
            }
        });

        return $deleted;
    }
}
