<?php

namespace App\Modules\Storefront\Application\Builder;

use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use App\Modules\Storefront\Infrastructure\Models\BuilderPreviewLink;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * B22c: "Preview on your phone" — share links that open the draft of one builder document on the
 * store without signing in.
 *
 * A link carries a 32-byte random token (base64url, 43 characters); only its sha256 is stored.
 * It lives 24 hours; at most 5 links of a document are live at once (the oldest are revoked
 * first). Creating and revoking are audited — never with the token or its hash.
 *
 * On the store, open() is called once per request (ResolveStorefront) with `?preview_token=`: a
 * live link of the request's organization opens the drafts of that organization's builder pages
 * through PreviewLinkScope (B23a: not only its own document, so the shopper can click through the
 * store); anything else leaves the published store, with no hint whether the token ever existed.
 */
class BuilderPreviewLinks
{
    public const TTL_HOURS = 24;

    public const MAX_LIVE = 5;

    private const TOKEN_PATTERN = '/^[A-Za-z0-9_-]{43}$/';

    public function __construct(
        private readonly AuditTrail $audit,
        private readonly PreviewLinkScope $scope,
    ) {}

    /**
     * A new link of the document's draft: the token (shown once, never stored) and its expiry.
     *
     * @return array{token: string, expires_at: CarbonImmutable}
     */
    public function create(BuilderDocument $document, ?string $userId): array
    {
        $token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');

        return DB::transaction(function () use ($document, $userId, $token) {
            // The document row serializes link creation, so the cap holds under concurrent requests.
            $locked = BuilderDocument::query()->whereKey($document->id)->lockForUpdate()->firstOrFail();
            $now = CarbonImmutable::now();
            $live = BuilderPreviewLink::query()->live()->where('builder_document_id', $locked->id)
                ->orderBy('created_at')->orderBy('id')->pluck('id');
            $older = $live->take(max(0, $live->count() - (self::MAX_LIVE - 1)))->values()->all();
            if ($older !== []) {
                BuilderPreviewLink::query()->whereIn('id', $older)->update(['revoked_at' => $now]);
            }
            $link = BuilderPreviewLink::query()->create([
                'organization_id' => $locked->organization_id,
                'builder_document_id' => $locked->id,
                'token_hash' => self::hash($token),
                'expires_at' => $now->addHours(self::TTL_HOURS),
                'created_by' => $userId,
                'created_at' => $now,
            ]);
            $this->audit->record('storefront.builder_preview_link_created', $locked, [], [
                'expires_at' => $link->expires_at->toIso8601String(),
            ], ['key' => $locked->key, 'link_id' => $link->id, 'revoked_older' => count($older)]);

            return ['token' => $token, 'expires_at' => $link->expires_at];
        });
    }

    /**
     * Revokes every live link of the document; the number revoked.
     */
    public function revokeAll(BuilderDocument $document): int
    {
        return DB::transaction(function () use ($document) {
            $revoked = BuilderPreviewLink::query()->live()->where('builder_document_id', $document->id)
                ->update(['revoked_at' => CarbonImmutable::now()]);
            $this->audit->record('storefront.builder_preview_links_revoked', $document, [], [], ['key' => $document->key, 'revoked' => $revoked]);

            return $revoked;
        });
    }

    /**
     * The storefront request's `?preview_token=` (the organization is already in the tenant
     * context, and the lookup is scoped to it): a live link opens the organization's drafts for
     * this request; anything else is ignored.
     */
    public function open(string $token): void
    {
        $this->scope->clear();
        if (preg_match(self::TOKEN_PATTERN, $token) !== 1) {
            return;
        }
        $document = BuilderPreviewLink::query()->live()->where('token_hash', self::hash($token))
            ->with('document')->first()?->document;
        if ($document !== null && in_array($document->kind, BuilderDocument::BUILDER_KINDS, true)) {
            $this->scope->open($document->id);
        }
    }

    /**
     * The end of the storefront request.
     */
    public function close(): void
    {
        $this->scope->clear();
    }

    private static function hash(string $token): string
    {
        return hash('sha256', $token);
    }
}
