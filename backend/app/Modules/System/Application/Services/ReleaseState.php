<?php

namespace App\Modules\System\Application\Services;

use App\Modules\Users\Application\Actions\SyncPermissionCatalog;
use FilesystemIterator;
use Illuminate\Database\Migrations\Migrator;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;

/**
 * OPS1: an update that was only half done — new code on an old database, permissions that were not
 * synced, or an old build of the web app. Each of them looks like a bug in the shop.
 */
final class ReleaseState
{
    public function __construct(private readonly SyncPermissionCatalog $permissions) {}

    public function pendingMigrations(): int
    {
        /** @var Migrator $migrator */
        $migrator = app('migrator');
        $files = $migrator->getMigrationFiles([database_path('migrations'), ...$migrator->paths()]);

        // An empty database has no table that says what was run.
        return count(array_diff(array_keys($files), $migrator->repositoryExists() ? $migrator->getRepository()->getRan() : []));
    }

    public function missingPermissions(): int
    {
        return $this->permissions->missing();
    }

    /**
     * Whether source files of the web app are newer than its build; null when that cannot be told
     * (the build is made elsewhere, or there is none).
     */
    public function webAppIsOld(): ?bool
    {
        $frontend = (string) config('pos.frontend_path');
        $built = @filemtime($frontend.'/dist/index.html');
        if ($built === false || ! is_dir($frontend.'/src')) {
            return null;
        }

        if ((int) @filemtime($frontend.'/package-lock.json') > $built) {
            return true;
        }
        $files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($frontend.'/src', FilesystemIterator::SKIP_DOTS));
        foreach ($files as $file) {
            if ($file->getMTime() > $built) {
                return true;
            }
        }

        return false;
    }
}
