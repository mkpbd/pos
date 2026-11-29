<?php

namespace App\Modules\Storefront\Application\Builder;

/**
 * B22c: the one builder document a phone preview link (`?preview_token=`) opens as a draft in
 * this storefront request (request-scoped; set by ResolveStorefront, cleared after the request).
 *
 * BuilderPages answers its `published` reads of that document with the draft — and only of that
 * document; everything else stays published — and the storefront content cache is neither read
 * nor written while a link is open (CacheStorefrontContentVersion), so a draft never reaches
 * shoppers through a cached bootstrap or page.
 */
final class PreviewLinkScope
{
    private ?string $documentId = null;

    private ?string $key = null;

    public function open(string $documentId, string $key): void
    {
        $this->documentId = $documentId;
        $this->key = $key;
    }

    public function clear(): void
    {
        $this->documentId = null;
        $this->key = null;
    }

    public function active(): bool
    {
        return $this->key !== null;
    }

    /**
     * The key of the open document, or null.
     */
    public function key(): ?string
    {
        return $this->key;
    }

    /**
     * Whether the document with this key is shown as its draft.
     */
    public function opens(string $key): bool
    {
        return $this->key !== null && $this->key === $key;
    }

    /**
     * Whether the document with this id is shown as its draft (popups are asked for by id).
     */
    public function opensDocument(string $documentId): bool
    {
        return $this->documentId !== null && $this->documentId === strtolower($documentId);
    }
}
