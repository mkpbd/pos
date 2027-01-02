<?php

namespace App\Modules\System\Application\Actions;

use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\System\Application\Services\OpsAlerts;
use App\Modules\System\Domain\ErrorLog\ErrorText;
use App\Modules\System\Domain\Exceptions\BackupRunning;
use App\Modules\System\Domain\Exceptions\BackupsNotConfigured;
use App\Modules\System\Infrastructure\Backups\PostgresTools;
use App\Modules\System\Infrastructure\Backups\UploadedFilesMirror;
use App\Modules\System\Infrastructure\Models\SystemBackup;
use Carbon\CarbonInterface;
use Illuminate\Contracts\Cache\Lock;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use RuntimeException;
use Throwable;

/**
 * G1b, OPS1: one backup — `pg_dump --format=custom` of the default connection to
 * `{path}/pos-{database}-{Ymd-His}.dump` (written as `.partial`, renamed on success), its sha256
 * in `{file}.sha256`, the copy of the uploaded files (UploadedFilesMirror), the optional off-site
 * hooks, then the retention of older files. A problem with the uploaded files or the off-site copy
 * never turns a good database dump into a failed backup: it is recorded and alerted on its own.
 * The row stays `running` until all of it is done; its file name is set once the dump is good.
 *
 * Only one backup runs at a time (cache lock); a failure is recorded on the row (sanitised),
 * audited and sent to the operations alert channel. Used by `pos:backup` and the RunBackup job.
 */
final class PerformBackup
{
    public const LOCK = 'system:backup:run';

    public function __construct(
        private readonly PostgresTools $tools,
        private readonly UploadedFilesMirror $uploads,
        private readonly AuditTrail $audit,
        private readonly OpsAlerts $alerts,
    ) {}

    /**
     * @param  'schedule'|'user'  $triggeredBy
     * @param  string|null  $backupId  the row created when the run was queued ("Back up now")
     * @param  bool  $acceptDeletions  most uploaded files were deleted on purpose (UploadedFilesMirror)
     */
    public function __invoke(string $triggeredBy, ?string $userId = null, ?string $backupId = null, bool $acceptDeletions = false): ?SystemBackup
    {
        if (! PostgresTools::isPostgres()) {
            throw new BackupsNotConfigured;
        }

        $lock = self::lock();
        if (! $lock->get()) {
            if ($backupId !== null) {
                SystemBackup::query()->whereKey($backupId)->where('status', SystemBackup::RUNNING)->update([
                    'status' => SystemBackup::FAILED, 'finished_at' => now(), 'error' => 'Another backup was running.',
                ]);
            }
            throw BackupRunning::backup();
        }

        try {
            self::closeInterruptedRuns($backupId);

            if ($backupId !== null) {
                $backup = SystemBackup::query()->find($backupId);
                if ($backup === null || $backup->status !== SystemBackup::RUNNING) {
                    return $backup;
                }
                $backup->update(['started_at' => now()]);
            } else {
                $backup = SystemBackup::query()->create([
                    'started_at' => now(),
                    'status' => SystemBackup::RUNNING,
                    'triggered_by' => $triggeredBy,
                    'user_id' => $userId,
                ]);
            }

            return $this->run($backup, $acceptDeletions);
        } finally {
            $lock->release();
        }
    }

    public static function lock(): Lock
    {
        // The dump, the uploaded files and two off-site commands, each within the timeout.
        return Cache::lock(self::LOCK, PostgresTools::timeout() * 4 + 600);
    }

    /**
     * Whether a backup is running or queued (a `running` row that is not stale, or the lock is held).
     */
    public static function isBusy(): bool
    {
        self::closeInterruptedRuns();
        if (SystemBackup::query()->where('status', SystemBackup::RUNNING)->exists()) {
            return true;
        }

        $lock = self::lock();
        if ($lock->get()) {
            $lock->release();

            return false;
        }

        return true;
    }

    /**
     * `running` rows without progress for longer than any step may take belong to a process that
     * died (or a queued run no worker picked up): they are closed so they no longer block backups.
     * When the dump was already good, only the steps after it count as failed.
     */
    public static function closeInterruptedRuns(?string $exceptId = null): void
    {
        $silentSince = now()->subSeconds(PostgresTools::timeout() + 900);
        SystemBackup::query()
            ->where('status', SystemBackup::RUNNING)
            ->where('started_at', '<', $silentSince)
            ->where('updated_at', '<', $silentSince)
            ->when($exceptId !== null, fn ($q) => $q->whereKeyNot($exceptId))
            ->get()
            ->each(function (SystemBackup $backup) {
                if ($backup->file_name === null) {
                    $reason = 'The backup was interrupted (the process stopped, or no queue worker picked it up).';
                    $backup->update(['status' => SystemBackup::FAILED, 'finished_at' => now(), 'error' => $reason]);
                } else {
                    $step = $backup->files_status === null ? 'files' : 'offsite';
                    $reason = $step === 'files' ? 'The copy of the uploaded files was interrupted.' : 'The off-site copy was interrupted.';
                    self::save($backup, ['status' => SystemBackup::SUCCEEDED, 'finished_at' => now(), $step.'_status' => 'failed', $step.'_error' => $reason]);
                }
                app(OpsAlerts::class)->send('backup', 'A backup was interrupted', [
                    'The backup started at '.$backup->started_at->toIso8601String().' did not finish.',
                    'Error: '.$reason,
                ], OpsAlerts::adminUrl('system-status'), 'Open system status');
            });
    }

    /**
     * An update backs up before it migrates, so the new code may meet a table without the columns
     * about the uploaded files: the backup must work all the same.
     *
     * @param  array<string, mixed>  $values
     */
    private static function save(SystemBackup $backup, array $values): void
    {
        $about = array_intersect_key($values, array_flip(['files_status', 'files_count', 'files_bytes', 'files_error']));
        if ($about !== [] && ! Schema::hasColumn('system_backups', 'files_status')) {
            $values = array_diff_key($values, $about);
        }
        $backup->update($values);
    }

    /**
     * Removes the database password, connection strings and personal data from a process or
     * exception text.
     */
    public static function scrub(string $text, int $limit = 2000): string
    {
        $password = PostgresTools::password();
        if ($password !== '') {
            $text = str_replace($password, '[redacted]', $text);
        }

        return ErrorText::sanitise($text, $limit);
    }

    private function run(SystemBackup $backup, bool $acceptDeletions): SystemBackup
    {
        // "Back up now" runs in a queue job, which the worker kills at its own timeout (RunBackup).
        $deadline = $backup->triggered_by === 'user' ? now()->addSeconds(PostgresTools::timeout() + 240) : null;
        $dir = rtrim(str_replace('\\', '/', (string) config('pos.backup.path')), '/');
        $database = (string) preg_replace('/[^A-Za-z0-9_\-]+/', '_', PostgresTools::liveDatabase());
        $name = 'pos-'.$database.'-'.now()->format('Ymd-His').'.dump';
        $file = $dir.'/'.$name;
        $partial = $file.'.partial';

        try {
            self::ensureDirectory($dir);

            $result = $this->tools->dump($partial);
            if ($result->failed()) {
                throw new RuntimeException('pg_dump failed (exit code '.$result->exitCode().'): '.self::excerpt($result->errorOutput() ?: $result->output()));
            }
            if (! is_file($partial) || filesize($partial) === 0) {
                throw new RuntimeException('pg_dump finished but wrote no file.');
            }
            if (! @rename($partial, $file)) {
                throw new RuntimeException('The finished dump could not be renamed to '.$name.'.');
            }
            @chmod($file, 0600);

            $hash = (string) hash_file('sha256', $file);
            if (file_put_contents($file.'.sha256', "{$hash}  {$name}\n") === false) {
                throw new RuntimeException('The checksum file could not be written.');
            }
            @chmod($file.'.sha256', 0600);

            $backup->update([
                'file_name' => $name,
                'size_bytes' => (int) filesize($file),
                'sha256' => $hash,
                'error' => null,
            ]);
        } catch (Throwable $e) {
            if (is_file($partial)) {
                @unlink($partial);
            }
            $backup->update(['status' => SystemBackup::FAILED, 'finished_at' => now(), 'error' => self::scrub($e->getMessage())]);
            $this->audited($backup);
            $this->alerts->send('backup', 'Database backup failed', [
                'The database backup started at '.$backup->started_at->toIso8601String().' failed.',
                'Error: '.$backup->error,
            ], OpsAlerts::adminUrl('system-status'), 'Open system status');

            return $backup;
        }

        $filesCopied = $this->uploadedFiles($backup, $acceptDeletions, $deadline);
        $this->offsite($backup, $file, $filesCopied, $deadline);
        $backup->update(['status' => SystemBackup::SUCCEEDED, 'finished_at' => now()]);
        $this->audited($backup);

        try {
            $this->applyRetention($dir);
        } catch (Throwable $e) {
            Log::warning('Backup retention failed.', ['message' => self::scrub($e->getMessage(), 500)]);
        }

        return $backup;
    }

    /**
     * Seconds the next step may take: the timeout, or what is left of the run's time.
     */
    private static function secondsLeft(?CarbonInterface $deadline): int
    {
        return $deadline === null ? PostgresTools::timeout() : min(PostgresTools::timeout(), max(30, $deadline->getTimestamp() - now()->getTimestamp()));
    }

    /**
     * @return bool whether the copy of the uploaded files is complete
     */
    private function uploadedFiles(SystemBackup $backup, bool $acceptDeletions, ?CarbonInterface $deadline): bool
    {
        if (! config('pos.backup.files')) {
            self::save($backup, ['files_status' => 'skipped']);

            return false;
        }

        try {
            $copy = $this->uploads->update((int) config('pos.backup.keep_days'), self::secondsLeft($deadline), $acceptDeletions);
            self::save($backup, ['files_status' => 'succeeded', 'files_count' => $copy['files'], 'files_bytes' => $copy['bytes'], 'files_error' => null]);

            return true;
        } catch (Throwable $e) {
            $error = self::scrub($e->getMessage());
            self::save($backup, ['files_status' => 'failed', 'files_error' => $error]);
            $this->alerts->send('backup', 'Backup of the uploaded files failed', [
                'The database backup '.$backup->file_name.' was made, but the copy of the uploaded files (photos) is not complete.',
                'Error: '.$error,
            ], OpsAlerts::adminUrl('system-status'), 'Open system status');

            return false;
        }
    }

    private function offsite(SystemBackup $backup, string $file, bool $filesCopied, ?CarbonInterface $deadline): void
    {
        $commands = array_filter([
            'Database' => [trim((string) config('pos.backup.after_command')), $file],
            // A copy that failed half-way is not sent: the last complete one stays where it is.
            'Uploaded files' => [$filesCopied ? trim((string) config('pos.backup.files_after_command')) : '', UploadedFilesMirror::folder()],
        ], fn (array $command) => $command[0] !== '');
        if ($commands === []) {
            $backup->update(['offsite_status' => 'skipped']);

            return;
        }

        $errors = [];
        foreach ($commands as $what => [$template, $path]) {
            $backup->touch();
            try {
                $result = $this->tools->afterCommand($template, $path, self::secondsLeft($deadline));
                if ($result->failed()) {
                    $errors[] = $what.': exit code '.$result->exitCode().': '.self::excerpt($result->errorOutput() ?: $result->output());
                }
            } catch (Throwable $e) {
                $errors[] = $what.': '.$e->getMessage();
            }
        }
        $error = $errors === [] ? null : implode("\n", $errors);

        $backup->update([
            'offsite_status' => $error === null ? 'succeeded' : 'failed',
            'offsite_error' => $error === null ? null : self::scrub($error),
        ]);

        if ($error !== null) {
            $this->alerts->send('backup', 'Off-site copy of the backup failed', [
                'The backup '.$backup->file_name.' was made, but the off-site command failed.',
                'Error: '.$backup->offsite_error,
            ], OpsAlerts::adminUrl('system-status'), 'Open system status');
        }
    }

    private function audited(SystemBackup $backup): void
    {
        $this->audit->record('system.backup_run', $backup, new: [
            'triggered_by' => $backup->triggered_by,
            'file' => $backup->file_name,
            'size' => $backup->size_bytes,
            'status' => $backup->status,
            'files_status' => $backup->getAttributes()['files_status'] ?? null,
            'offsite_status' => $backup->offsite_status,
        ], context: array_filter(['requested_by' => $backup->user_id]));
    }

    /**
     * Deletes backups older than keep_days (files, then the row is marked `file_deleted_at`),
     * never the newest keep_min successful ones; removes `.partial` leftovers older than a day.
     */
    private function applyRetention(string $dir): void
    {
        $keepDays = (int) config('pos.backup.keep_days');
        $keepMin = max(1, (int) config('pos.backup.keep_min'));

        if ($keepDays > 0) {
            SystemBackup::query()
                ->where('status', SystemBackup::SUCCEEDED)
                ->whereNull('file_deleted_at')
                ->orderByDesc('started_at')
                ->get()
                ->slice($keepMin)
                ->filter(fn (SystemBackup $b) => ($b->finished_at ?? $b->started_at)->lt(now()->subDays($keepDays)))
                ->each(function (SystemBackup $old) use ($dir) {
                    foreach ([$dir.'/'.$old->file_name, $dir.'/'.$old->file_name.'.sha256'] as $path) {
                        if (is_file($path)) {
                            @unlink($path);
                        }
                    }
                    $old->update(['file_deleted_at' => now()]);
                });
        }

        foreach (glob($dir.'/pos-*.dump.partial') ?: [] as $leftover) {
            if (filemtime($leftover) < now()->subDay()->getTimestamp()) {
                @unlink($leftover);
            }
        }
    }

    private static function ensureDirectory(string $dir): void
    {
        // Created private to the application's user (where the OS has such permissions); an
        // existing folder keeps the permissions the operator gave it.
        if (! is_dir($dir) && ! @mkdir($dir, 0700, true) && ! is_dir($dir)) {
            throw new RuntimeException('The backup folder could not be created (POS_BACKUP_PATH).');
        }
        if (! is_writable($dir)) {
            throw new RuntimeException('The backup folder is not writable (POS_BACKUP_PATH).');
        }
    }

    /**
     * The last lines of a process output, which name the actual error.
     */
    public static function excerpt(string $output, int $limit = 1500): string
    {
        $output = trim($output);

        return strlen($output) > $limit ? '…'.substr($output, -$limit) : $output;
    }
}
