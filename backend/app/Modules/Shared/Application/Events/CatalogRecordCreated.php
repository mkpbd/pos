<?php

namespace App\Modules\Shared\Application\Events;

/**
 * A product or a category was created. Dispatched synchronously inside the owning module's
 * transaction (Products: SaveProduct, Catalog: SaveCategory); the OnlineCatalog module gives the
 * new record its storefront page right away — a published product listing, a visible category
 * listing — so every product and category is on the online store by default (WEB1).
 *
 * @phpstan-type Kind 'product'|'category'
 */
final readonly class CatalogRecordCreated
{
    /**
     * @param  'product'|'category'  $kind
     */
    public function __construct(
        public string $kind,
        public string $organizationId,
        public string $id,
        public string $name,
    ) {}
}
