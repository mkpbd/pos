<?php

namespace App\Modules\Catalog\Application\Actions;

use App\Modules\Catalog\Infrastructure\Models\Brand;
use App\Modules\Shared\Application\Events\CatalogRecordCreated;
use Illuminate\Support\Facades\DB;

/**
 * Saves a brand (audited by SaveCatalogRecord). A new brand is on the online store by
 * default (WEB1: CatalogRecordCreated, in the same transaction).
 */
class SaveBrand
{
    public function __construct(private readonly SaveCatalogRecord $save) {}

    /**
     * @param  array<string, mixed>  $attributes  validated
     */
    public function __invoke(?Brand $brand, array $attributes): Brand
    {
        return DB::transaction(function () use ($brand, $attributes) {
            $saved = ($this->save)($brand ?? new Brand, $attributes, 'brand');
            if ($brand === null) {
                event(new CatalogRecordCreated('brand', $saved->organization_id, $saved->id, $saved->name));
            }

            return $saved;
        });
    }
}
