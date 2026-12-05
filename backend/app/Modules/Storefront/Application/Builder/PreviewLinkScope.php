<?php

namespace App\Modules\Storefront\Application\Builder;

/**
 * B22c: the builder document a phone preview link (`?preview_token=`) was made for, open in this
 * storefront request (request-scoped; set by ResolveStorefront, cleared after the request).
 *
 * B23a: while a link is open the shopper may click through the whole store, so BuilderPages
 * answers every `published` read with the draft of that document (any document of the request's
 * organization — the link was found under the same tenant scope, so another store's drafts are
 * never reachable). Popups stay as they are except the link's own popup. The storefront content
 * cache is neither read nor written while a link is open (CacheStorefrontContentVersion), so a
 * draft never reaches shoppers through a cached bootstrap or page.
 */
final class PreviewLinkScope
{
    private ?string $documentId = null;

    public function open(string $documentId): void
    {
        $this->documentId = $documentId;
    }

    public function clear(): void
    {
        $this->documentId = null;
    }

    public function active(): bool
    {
        return $this->documentId !== null;
    }

    /**
     * Whether the link was made for the document with this id (popups are asked for by id).
     */
    public function opensDocument(string $documentId): bool
    {
        return $this->documentId !== null && $this->documentId === strtolower($documentId);
    }
}
