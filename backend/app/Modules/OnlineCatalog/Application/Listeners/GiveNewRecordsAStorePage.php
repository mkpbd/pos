<?php

namespace App\Modules\OnlineCatalog\Application\Listeners;

use App\Modules\OnlineCatalog\Application\Queries\ListingEditor;
use App\Modules\OnlineCatalog\Infrastructure\Models\BrandListing;
use App\Modules\OnlineCatalog\Infrastructure\Models\CategoryListing;
use App\Modules\OnlineCatalog\Infrastructure\Models\ProductListing;
use App\Modules\Shared\Application\Events\CatalogRecordCreated;
use App\Modules\Shared\Application\Events\PublicAddressChanged;

/**
 * WEB1: a new product, category or brand is on the online store by default. The product gets
 * a published listing (live once it is active and has an active variant), the category and
 * the brand a visible one, each with a slug from its name. Runs inside the creating transaction, so a
 * failed create leaves no listing behind. Hiding works as before: unpublish the product or
 * switch the category or brand off under Online store, and that choice is never overwritten here.
 */
class GiveNewRecordsAStorePage
{
    public function handle(CatalogRecordCreated $event): void
    {
        [$model, $key, $prefix, $defaults] = match ($event->kind) {
            'category' => [CategoryListing::class, 'category_id', '/category/', ['is_visible' => true]],
            'brand' => [BrandListing::class, 'brand_id', '/brand/', ['is_visible' => true]],
            default => [ProductListing::class, 'product_id', '/product/', ['is_published' => true]],
        };

        if ($model::query()->withoutGlobalScope('organization')->where($key, $event->id)->exists()) {
            return;
        }

        $listing = new $model;
        $listing->forceFill([
            'organization_id' => $event->organizationId,
            $key => $event->id,
            'slug' => ListingEditor::suggestSlug($event->name, $model, null),
        ] + $defaults)->save();

        // B16: a new public address drops any redirect away from it.
        PublicAddressChanged::dispatchFor($event->organizationId, $prefix, null, $listing->slug);
    }
}
