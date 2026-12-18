<?php

namespace App\Modules\Shared\Application\Events;

/**
 * A product, category or brand was created. Dispatched synchronously inside the owning
 * module's transaction (Products: SaveProduct, Catalog: SaveCategory / SaveBrand); the
 * OnlineCatalog module gives the new record its storefront page right away — a published
 * product listing, a visible category or brand listing — so every product, category and brand
 * is on the online store by default (WEB1).
 */
final readonly class CatalogRecordCreated
{
    /**
     * @param  'product'|'category'|'brand'  $kind
     */
    public function __construct(
        public string $kind,
        public string $organizationId,
        public string $id,
        public string $name,
    ) {}
}
