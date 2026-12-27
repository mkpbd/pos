<?php

namespace App\Modules\Media;

use App\Modules\Media\Application\Contracts\MediaLibrary;
use App\Modules\Media\Application\Contracts\PictureCleaner;
use App\Modules\Media\Infrastructure\Console\OptimizeMediaCommand;
use App\Modules\Media\Infrastructure\EloquentMediaLibrary;
use App\Modules\Media\Infrastructure\Imaging\GdImageProcessor;
use App\Modules\Shared\Infrastructure\Providers\ModuleServiceProvider;
use Illuminate\Contracts\Auth\Access\Authorizable;
use Illuminate\Support\Facades\Gate;

/**
 * The organization's image library for storefront content: uploads, alt text,
 * WebP renditions, and in-use protection on delete. B11: picture editing (GD),
 * focal points, scaling down oversized uploads, `media:optimize`.
 */
class MediaServiceProvider extends ModuleServiceProvider
{
    public function register(): void
    {
        $this->app->bind(MediaLibrary::class, EloquentMediaLibrary::class);
        $this->app->bind(PictureCleaner::class, GdImageProcessor::class);
    }

    public function boot(): void
    {
        parent::boot();

        // AC0: the editors that embed the picture picker (content pages, store builder, web catalog)
        // may browse the library; uploading, editing and deleting pictures stay with media.manage.
        Gate::define('media.read', fn (Authorizable $user) => $user->can('media.manage') || $user->can('cms.manage')
            || $user->can('storefront.manage') || $user->can('online_catalog.manage') || $user->can('app_design.manage'));

        if ($this->app->runningInConsole()) {
            $this->commands([OptimizeMediaCommand::class]);
        }
    }

    protected function permissions(): array
    {
        return [
            'media.manage' => 'Upload images, edit them, set their alt text and focal point, and delete unused ones',
        ];
    }
}
