<?php

namespace App\Modules\Products\Application\Contracts;

/**
 * PD1: a module's part of deleting a product for good. Before the product and its variants
 * are removed, each step removes the module's own set-up rows for them (settings, not
 * history: an empty stock level, a reorder rule, a supplier catalog entry, the web listing).
 * Rows that record business history are left alone: the database refuses the delete
 * (foreign keys RESTRICT) and the whole operation is rolled back.
 *
 * Steps run inside the delete's transaction and are tagged with TAG in their module's
 * service provider.
 */
interface ProductPurgeStep
{
    public const TAG = 'products.purge_steps';

    /**
     * @param  list<string>  $variantIds  every variant of the product, archived ones included
     */
    public function purge(string $productId, array $variantIds): void;
}
