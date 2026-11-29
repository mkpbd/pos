<?php

namespace App\Modules\Storefront\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Table;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * B22c: a phone preview link of one builder document's draft. `token_hash` is the sha256 of the
 * token in the link (the token itself is never stored).
 *
 * @property string $id
 * @property string $organization_id
 * @property string $builder_document_id
 * @property string $token_hash
 * @property CarbonImmutable $expires_at
 * @property ?string $created_by
 * @property CarbonImmutable $created_at
 * @property ?CarbonImmutable $revoked_at
 * @property ?BuilderDocument $document
 */
#[Table(timestamps: false)]
#[Fillable(['organization_id', 'builder_document_id', 'token_hash', 'expires_at', 'created_by', 'created_at', 'revoked_at'])]
class BuilderPreviewLink extends Model
{
    use BelongsToOrganization, HasUuids;

    protected function casts(): array
    {
        return [
            'expires_at' => 'immutable_datetime',
            'created_at' => 'immutable_datetime',
            'revoked_at' => 'immutable_datetime',
        ];
    }

    /**
     * @return BelongsTo<BuilderDocument, $this>
     */
    public function document(): BelongsTo
    {
        return $this->belongsTo(BuilderDocument::class, 'builder_document_id');
    }

    /**
     * Not revoked and not expired.
     *
     * @param  Builder<BuilderPreviewLink>  $query
     */
    public function scopeLive(Builder $query): void
    {
        $query->whereNull('revoked_at')->where('expires_at', '>', CarbonImmutable::now());
    }
}
