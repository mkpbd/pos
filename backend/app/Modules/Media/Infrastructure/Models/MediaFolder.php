<?php

namespace App\Modules\Media\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\TracksAuthor;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * MF1: a folder of the media library (one level). Admin-only: shoppers never see folders.
 *
 * @property string $id
 * @property string $organization_id
 * @property string $name
 */
#[Fillable(['organization_id', 'name'])]
class MediaFolder extends Model
{
    use BelongsToOrganization, HasUuids, TracksAuthor;

    protected $table = 'media_folders';

    /**
     * @return HasMany<Media, $this>
     */
    public function media(): HasMany
    {
        return $this->hasMany(Media::class, 'folder_id');
    }
}
