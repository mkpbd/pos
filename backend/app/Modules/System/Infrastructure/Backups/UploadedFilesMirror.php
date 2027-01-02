<?php

namespace App\Modules\System\Infrastructure\Backups;

use FilesystemIterator;
use Generator;
use Illuminate\Support\Facades\File;
use RecursiveCallbackFilterIterator;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;
use RuntimeException;
use SplFileInfo;

/**
 * OPS1: keeps a copy of the uploaded files next to the database dumps.
 *
 *   {backup path}/files/current/public/…, …/private/…   the files as they are now
 *   {backup path}/files/deleted/{date}/…                files that were deleted or replaced since
 *
 * Only new and changed files are copied, so a nightly run is short after the first one. A file that
 * is gone from the shop moves to `deleted` and is removed for good after the keep period: a photo
 * deleted by mistake can be put back, and personal data does not stay longer than in the dumps.
 * When most files are gone at once, the folder was lost, not tidied up: the copy then keeps them
 * until somebody confirms (`pos:backup --accept-deletions`).
 * Files on a cloud disk (MEDIA_DISK=s3) are not here to be copied.
 */
final class UploadedFilesMirror
{
    /** Made again when needed, or only waiting for a job: not worth a copy. */
    private const LEFT_OUT = ['private/exports', 'private/imports', 'private/pdf-render', 'private/social-feeds'];

    private const PARTIAL = '.pos-partial';

    /** Fewer missing files than this are never taken for a lost folder, unless nothing is left. */
    private const FEW = 20;

    public static function folder(): string
    {
        return rtrim(str_replace('\\', '/', (string) config('pos.backup.path')), '/').'/files';
    }

    /**
     * @param  int|null  $seconds  stop copying after this time; the next run goes on from there
     * @param  bool  $acceptDeletions  do not take many missing files for a lost folder
     * @return array{files: int, bytes: int, copied: int, set_aside: int} the copy after the run
     */
    public function update(int $keepDays, ?int $seconds = null, bool $acceptDeletions = false): array
    {
        $until = $seconds === null ? PHP_INT_MAX : hrtime(true) + $seconds * 1_000_000_000;
        $problems = [];
        $current = self::folder().'/current';
        $deleted = self::folder().'/deleted/'.now()->format('Y-m-d');
        $result = ['files' => 0, 'bytes' => 0, 'copied' => 0, 'set_aside' => 0];

        foreach (self::sources() as $name => $source) {
            $target = $current.'/'.$name;

            foreach ($this->files($source, $name) as $path => $file) {
                $copy = $target.'/'.$path;
                $known = is_file($copy);
                // Two seconds of slack: some network and USB drives keep times that coarse.
                if (! $known || filesize($copy) !== $file->getSize() || $file->getMTime() > filemtime($copy) + 2) {
                    if (hrtime(true) > $until) {
                        throw new RuntimeException('Copying took longer than '.intdiv((int) $seconds, 60).' minutes and was stopped. The next backup goes on from there.');
                    }
                    if ($known) {
                        $this->move($copy, $deleted.'/'.$name.'/'.$path);
                        $result['set_aside']++;
                    }
                    if (! $this->copy($file, $copy)) {
                        continue;
                    }
                    $result['copied']++;
                }
                $result['files']++;
                $result['bytes'] += (int) filesize($copy);
            }

            $missing = [];
            $kept = 0;
            foreach ($this->files($target) as $path => $file) {
                if (str_ends_with($path, self::PARTIAL)) {
                    @unlink($file->getPathname());
                } elseif (is_file($source.'/'.$path)) {
                    $kept++;
                } else {
                    $missing[] = $path;
                }
            }

            $lost = count($missing) > $kept && ($kept === 0 || count($missing) >= self::FEW);
            if ($lost && ! $acceptDeletions) {
                $problems[] = count($missing).' of the '.(count($missing) + $kept)." files in the copy are gone from the upload folder \"{$name}\". They stay in the copy. "
                    .'If the folder was lost or is not mounted, put it back. If they were deleted on purpose, run "php artisan pos:backup --accept-deletions" once.';

                continue;
            }
            foreach ($missing as $path) {
                $this->move($target.'/'.$path, $deleted.'/'.$name.'/'.$path);
                $result['set_aside']++;
            }
        }

        // Also without removing what was set aside earlier: it may be needed now.
        if ($problems !== []) {
            throw new RuntimeException(implode(' ', $problems));
        }
        $this->forget($keepDays);

        return $result;
    }

    /**
     * @return array<string, string> name in the copy => folder of the application
     */
    private static function sources(): array
    {
        return array_map(
            fn (string $disk) => rtrim(str_replace('\\', '/', (string) config("filesystems.disks.{$disk}.root")), '/'),
            ['public' => 'public', 'private' => 'local'],
        );
    }

    /**
     * @return Generator<string, SplFileInfo> path below the folder => file; links are not followed
     */
    private function files(string $folder, string $name = ''): Generator
    {
        if (! is_dir($folder)) {
            return;
        }

        $start = strlen($folder) + 1;
        $relative = fn (SplFileInfo $file) => substr(str_replace('\\', '/', $file->getPathname()), $start);
        $backups = dirname(self::folder());

        $entries = new RecursiveIteratorIterator(new RecursiveCallbackFilterIterator(
            new RecursiveDirectoryIterator($folder, FilesystemIterator::SKIP_DOTS),
            fn (SplFileInfo $file) => ! $file->isLink() && ($name === '' || (
                ! in_array($name.'/'.$relative($file), self::LEFT_OUT, true)
                && str_replace('\\', '/', $file->getPathname()) !== $backups
            )),
        ));

        foreach ($entries as $file) {
            if ($file->isFile() && $file->getFilename() !== '.gitignore') {
                yield $relative($file) => $file;
            }
        }
    }

    /**
     * @return bool false when the file was deleted while the backup ran
     */
    private function copy(SplFileInfo $file, string $target): bool
    {
        File::ensureDirectoryExists(dirname($target), 0700);
        $modified = $file->getMTime();

        // The finished file appears at once: an interrupted run never leaves half a photo behind.
        if (! @copy($file->getPathname(), $target.self::PARTIAL)) {
            @unlink($target.self::PARTIAL);
            clearstatcache(true, $file->getPathname());
            if (! is_file($file->getPathname())) {
                return false;
            }
            throw new RuntimeException('An uploaded file could not be copied: '.basename($target).'.');
        }
        @touch($target.self::PARTIAL, $modified);
        @chmod($target.self::PARTIAL, 0600);
        if (! @rename($target.self::PARTIAL, $target)) {
            throw new RuntimeException('A copied file could not be renamed: '.basename($target).'.');
        }
        clearstatcache(true, $target);

        return true;
    }

    private function move(string $from, string $to): void
    {
        File::ensureDirectoryExists(dirname($to), 0700);
        if (! @rename($from, $to)) {
            throw new RuntimeException('A deleted file could not be set aside: '.basename($from).'.');
        }
        clearstatcache(true, $from);
    }

    private function forget(int $keepDays): void
    {
        if ($keepDays <= 0) {
            return;
        }

        $oldest = now()->subDays($keepDays)->format('Y-m-d');
        foreach (glob(self::folder().'/deleted/*', GLOB_ONLYDIR) ?: [] as $day) {
            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', basename($day)) === 1 && basename($day) < $oldest) {
                File::deleteDirectory($day);
            }
        }
    }
}
