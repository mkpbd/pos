<?php

namespace App\Modules\System\Tests\Feature;

use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\System\Infrastructure\Backups\UploadedFilesMirror;
use App\Modules\System\Infrastructure\Models\SystemBackup;
use App\Modules\System\Infrastructure\Notifications\OpsAlertNotification;
use App\Modules\System\Tests\Concerns\UsesBackupFolder;
use App\Modules\Users\Infrastructure\Models\User;
use Closure;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Process\PendingProcess;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use RuntimeException;
use Tests\TestCase;

/**
 * OPS1: the uploaded files next to the database dumps. Every test works on its own temporary
 * folders, never on the storage folder of the application.
 */
class UploadedFilesBackupTest extends TestCase
{
    use InteractsWithTenancy, RefreshDatabase, UsesBackupFolder;

    private string $uploads;

    /** Looks on while an off-site command runs. */
    private ?Closure $duringCommand = null;

    protected function setUp(): void
    {
        parent::setUp();

        $this->travelTo(now()->setTime(12, 0));
        $this->setUpBackupFolder();
        $this->uploads = $this->backupDir.'-uploads';
        config([
            'pos.backup.files' => true,
            'pos.ops_alert_emails' => ['ops@example.com'],
            'filesystems.disks.public.root' => $this->uploads.'/public',
            'filesystems.disks.local.root' => $this->uploads.'/private',
        ]);
        $this->beforeApplicationDestroyed(fn () => File::deleteDirectory($this->uploads));

        Process::fake([
            '*pg_dump*' => function (PendingProcess $process) {
                file_put_contents(Str::after((string) collect($process->command)->first(fn ($arg) => str_starts_with($arg, '--file=')), '--file='), 'PGDMP');

                return Process::result();
            },
            '*' => function () {
                ($this->duringCommand ?? fn () => null)();

                return Process::result();
            },
        ]);
    }

    private function upload(string $path, string $content, int $daysAgo = 1): void
    {
        File::ensureDirectoryExists(dirname($this->uploads.'/'.$path));
        file_put_contents($this->uploads.'/'.$path, $content);
        touch($this->uploads.'/'.$path, now()->subDays($daysAgo)->getTimestamp());
    }

    private function backUp(): SystemBackup
    {
        $this->travel(1)->seconds();
        $this->artisan('pos:backup')->assertSuccessful();
        clearstatcache();

        return SystemBackup::query()->latest('started_at')->first();
    }

    private function copied(string $path): string
    {
        return $this->backupDir.'/files/current/'.$path;
    }

    public function test_photos_and_private_files_are_copied_and_throwaway_files_are_not(): void
    {
        $this->upload('public/products/a/front.webp', 'photo-1');
        $this->upload('public/media/logo.svg', '<svg/>');
        $this->upload('private/live-chat/x.webp', 'chat');
        $this->upload('private/exports/report.xlsx', 'made again');
        $this->upload('private/imports/o/list.csv', 'waiting');
        $this->upload('public/.gitignore', '*');

        $backup = $this->backUp();

        $this->assertSame(['succeeded', 3, 17, null], [$backup->files_status, $backup->files_count, $backup->files_bytes, $backup->files_error]);
        $this->assertSame('photo-1', file_get_contents($this->copied('public/products/a/front.webp')));
        $this->assertSame('chat', file_get_contents($this->copied('private/live-chat/x.webp')));
        $this->assertDirectoryDoesNotExist($this->copied('private/exports'));
        $this->assertDirectoryDoesNotExist($this->copied('private/imports'));
        $this->assertFileDoesNotExist($this->copied('public/.gitignore'));
    }

    public function test_the_next_run_copies_only_what_is_new_or_changed(): void
    {
        $this->upload('public/same.webp', 'same');
        $this->upload('public/changed.webp', 'old', 3);
        $this->backUp();
        // Marks the copy: it would be lost if the unchanged file were copied again.
        file_put_contents($this->copied('public/same.webp'), 'mark');

        $this->upload('public/changed.webp', 'new', 0);
        $this->upload('public/added.webp', 'added');
        $backup = $this->backUp();

        $this->assertSame(3, $backup->files_count);
        $this->assertSame('mark', file_get_contents($this->copied('public/same.webp')));
        $this->assertSame('new', file_get_contents($this->copied('public/changed.webp')));
        $this->assertSame('added', file_get_contents($this->copied('public/added.webp')));
        $this->assertSame('old', file_get_contents($this->backupDir.'/files/deleted/'.now()->format('Y-m-d').'/public/changed.webp'));
    }

    public function test_a_deleted_file_is_kept_for_the_keep_period_and_then_removed(): void
    {
        config(['pos.backup.keep_days' => 14]);
        $this->upload('public/keep.webp', 'keep');
        $this->upload('public/products/gone.webp', 'gone');
        $this->backUp();
        $day = now()->format('Y-m-d');

        unlink($this->uploads.'/public/products/gone.webp');
        $backup = $this->backUp();

        $aside = $this->backupDir.'/files/deleted/'.$day.'/public/products/gone.webp';
        $this->assertSame(1, $backup->files_count);
        $this->assertFileDoesNotExist($this->copied('public/products/gone.webp'));
        $this->assertSame('gone', file_get_contents($aside));

        $this->travel(14)->days();
        $this->backUp();
        $this->assertFileExists($aside);

        $this->travel(1)->days();
        $this->backUp();
        $this->assertDirectoryDoesNotExist($this->backupDir.'/files/deleted/'.$day);
        $this->assertFileExists($this->copied('public/keep.webp'));
    }

    public function test_a_lost_upload_folder_never_empties_the_copy(): void
    {
        Notification::fake();
        config(['pos.backup.files_after_command' => 'send-files {folder}', 'pos.backup.after_command' => 'send-dump {file}']);
        $this->upload('public/a.webp', 'a');
        $this->backUp();

        File::deleteDirectory($this->uploads.'/public');
        $backup = $this->backUp();

        $this->assertSame(['succeeded', 'failed'], [$backup->status, $backup->files_status]);
        $this->assertStringContainsString('1 of the 1 files in the copy are gone from the upload folder "public"', $backup->files_error);
        $this->assertSame('a', file_get_contents($this->copied('public/a.webp')));
        $this->assertDirectoryDoesNotExist($this->backupDir.'/files/deleted');
        // The dump still leaves the server; the files were sent by the first run only.
        $this->assertSame('succeeded', $backup->offsite_status);
        Process::assertRanTimes(fn (PendingProcess $process) => str_contains(implode(' ', (array) $process->command), 'send-dump'), 2);
        Process::assertRanTimes(fn (PendingProcess $process) => str_contains(implode(' ', (array) $process->command), 'send-files'), 1);
        Notification::assertSentOnDemand(OpsAlertNotification::class);
    }

    public function test_a_lost_folder_with_a_new_file_in_it_does_not_empty_the_copy_either(): void
    {
        for ($i = 1; $i <= 25; $i++) {
            $this->upload("public/products/{$i}.webp", "photo {$i}");
        }
        $this->upload('private/live-chat/x.webp', 'chat');
        $this->backUp();
        $earlier = $this->backupDir.'/files/deleted/2020-01-01';
        File::ensureDirectoryExists($earlier);

        // The disk is not mounted; during the day somebody uploads one photo into the empty folder.
        File::deleteDirectory($this->uploads.'/public');
        $this->upload('public/products/new.webp', 'new', 0);
        $this->upload('private/live-chat/y.webp', 'chat 2', 0);
        $backup = $this->backUp();

        $this->assertSame('failed', $backup->files_status);
        $this->assertStringContainsString('25 of the 26 files', $backup->files_error);
        $this->assertSame('photo 25', file_get_contents($this->copied('public/products/25.webp')));
        // What is new is copied all the same, and what was set aside earlier stays as well.
        $this->assertSame('new', file_get_contents($this->copied('public/products/new.webp')));
        $this->assertSame('chat 2', file_get_contents($this->copied('private/live-chat/y.webp')));
        $this->assertDirectoryExists($earlier);

        // Somebody confirms that they were deleted on purpose.
        $this->artisan('pos:backup', ['--accept-deletions' => true])->assertSuccessful();
        $this->assertFileDoesNotExist($this->copied('public/products/25.webp'));
        $this->assertFileExists($this->backupDir.'/files/deleted/'.now()->format('Y-m-d').'/public/products/25.webp');
        $this->assertDirectoryDoesNotExist($earlier);
    }

    public function test_copying_stops_when_its_time_is_over_and_the_next_run_goes_on(): void
    {
        $this->setUpBackupFolder();
        $this->upload('public/a.webp', 'a');
        $mirror = app(UploadedFilesMirror::class);

        try {
            $mirror->update(14, -1);
            $this->fail('It did not stop.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('The next backup goes on from there', $e->getMessage());
        }
        $this->assertSame(1, $mirror->update(14, 60)['files']);
    }

    public function test_a_run_that_dies_after_the_dump_is_noticed(): void
    {
        Notification::fake();
        $died = fn (array $values) => SystemBackup::query()->create(['started_at' => now(), 'status' => 'running', 'triggered_by' => 'schedule', ...$values]);
        $inDump = $died([]);
        $inFiles = $died(['file_name' => 'a.dump']);
        $inOffsite = $died(['file_name' => 'b.dump', 'files_status' => 'succeeded']);
        $this->travel(config('pos.backup.timeout') + 901)->seconds();
        // Still going on: its last step was a moment ago.
        $slow = $died(['started_at' => now()->subHours(3), 'file_name' => 'c.dump', 'files_status' => 'succeeded']);

        $this->artisan('pos:heartbeat')->assertSuccessful();

        $state = fn (SystemBackup $backup) => array_values($backup->refresh()->only(['status', 'files_status', 'offsite_status']));
        $this->assertSame(['failed', null, null], $state($inDump));
        $this->assertSame(['succeeded', 'failed', null], $state($inFiles));
        $this->assertSame(['succeeded', 'succeeded', 'failed'], $state($inOffsite));
        $this->assertSame(['running', 'succeeded', null], $state($slow));
        $this->assertSame('The copy of the uploaded files was interrupted.', $inFiles->files_error);
        Notification::assertSentOnDemandTimes(OpsAlertNotification::class, 3);
    }

    public function test_the_row_is_running_until_the_files_are_copied_and_sent(): void
    {
        $seen = [];
        config(['pos.backup.after_command' => 'send-dump {file}']);
        $this->duringCommand = function () use (&$seen) {
            $row = SystemBackup::query()->sole();
            $seen = [$row->status, $row->files_status, $row->file_name !== null];
        };

        $this->assertSame('succeeded', $this->backUp()->status);
        $this->assertSame(['running', 'succeeded', true], $seen);
    }

    public function test_an_update_can_back_up_before_it_migrates(): void
    {
        $this->upload('public/a.webp', 'a');
        Schema::table('system_backups', fn (Blueprint $table) => $table->dropColumn(['files_status', 'files_count', 'files_bytes', 'files_error']));

        $this->artisan('pos:backup')->assertSuccessful();

        $this->assertSame('succeeded', DB::table('system_backups')->value('status'));
        $this->assertFileExists($this->copied('public/a.webp'));
    }

    public function test_a_shop_without_uploads_has_a_good_backup(): void
    {
        $backup = $this->backUp();

        $this->assertSame(['succeeded', 'succeeded', 0], [$backup->status, $backup->files_status, $backup->files_count]);
    }

    public function test_a_backup_folder_inside_the_uploads_is_not_copied_into_itself(): void
    {
        config(['pos.backup.path' => $this->uploads.'/private/backups']);
        $this->upload('private/live-chat/x.webp', 'chat');

        $this->backUp();
        $backup = $this->backUp();

        $this->assertSame(1, $backup->files_count);
        $this->assertDirectoryDoesNotExist($this->uploads.'/private/backups/files/current/private/backups');
    }

    public function test_the_file_hook_gets_the_escaped_folder_and_its_failure_is_recorded(): void
    {
        config(['pos.backup.files_after_command' => 'send-files {folder} remote:pos']);
        $this->upload('public/a.webp', 'a');

        $this->assertSame('succeeded', $this->backUp()->offsite_status);
        $expected = 'send-files '.escapeshellarg($this->backupDir.'/files').' remote:pos';
        Process::assertRan(fn (PendingProcess $process) => $process->command === $expected && $process->environment['PGPASSWORD'] === false);
    }

    public function test_status_warns_about_files_and_copies_that_stay_on_the_server(): void
    {
        config(['pos.backup.enabled' => true]);
        $this->actingAsUser(User::factory()->platformAdmin()->create());
        $codes = fn () => collect($this->getJson('/api/v1/platform/system/status')->assertOk()->json('data.warnings'))->pluck('code');
        $backup = SystemBackup::query()->create(['started_at' => now(), 'finished_at' => now(), 'status' => 'succeeded', 'triggered_by' => 'schedule',
            'verified_at' => now(), 'verify_status' => 'passed', 'verify_mode' => 'list', 'files_status' => 'succeeded', 'offsite_status' => 'skipped']);

        $this->assertContains('BACKUP_NOT_OFFSITE', $codes());
        config(['pos.backup.after_command' => 'send-dump {file}']);
        $this->assertContains('BACKUP_NOT_OFFSITE', $codes());
        config(['pos.backup.files_after_command' => 'send-files {folder}']);
        $this->assertEmpty($codes()->filter(fn (string $code) => str_starts_with($code, 'BACKUP')));

        $backup->update(['files_status' => 'failed', 'offsite_status' => 'failed']);
        $this->assertEmpty(array_diff(['BACKUP_FILES_FAILED', 'BACKUP_OFFSITE_FAILED'], $codes()->all()));
        $this->getJson('/api/v1/platform/system/status')->assertJsonPath('data.checks.backups.status', 'fail');
    }
}
