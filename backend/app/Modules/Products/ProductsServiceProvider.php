<?php

namespace App\Modules\Products;

use App\Modules\Imports\Application\Contracts\ImportHandler;
use App\Modules\Products\Application\Actions\AssignProductCategories;
use App\Modules\Products\Application\Contracts\LabelSources;
use App\Modules\Products\Application\Contracts\ProductCategoryAssignment;
use App\Modules\Products\Application\Contracts\ProductDirectory;
use App\Modules\Products\Application\Contracts\VariantStock;
use App\Modules\Products\Application\Contracts\VariantWebData;
use App\Modules\Products\Application\Imports\PriceUpdateImport;
use App\Modules\Products\Application\Imports\ProductsImport;
use App\Modules\Products\Application\Services\NoLabelSources;
use App\Modules\Products\Application\Services\NoVariantStock;
use App\Modules\Products\Application\Services\NoVariantWebData;
use App\Modules\Products\Infrastructure\Directory\EloquentProductDirectory;
use App\Modules\Shared\Infrastructure\Providers\ModuleServiceProvider;

/**
 * Products, their sellable variants (SKU, prices, barcodes) and images.
 */
class ProductsServiceProvider extends ModuleServiceProvider
{
    public function register(): void
    {
        $this->app->bind(ProductDirectory::class, EloquentProductDirectory::class);
        // AI2a: category changes from OnlineCatalog's AI category suggestions.
        $this->app->bind(ProductCategoryAssignment::class, AssignProductCategories::class);
        // P1a: replaced by Inventory (stock in the variant grid) and OnlineCatalog (web data).
        $this->app->bindIf(VariantStock::class, NoVariantStock::class);
        $this->app->bindIf(VariantWebData::class, NoVariantWebData::class);
        // ST1: replaced by Purchasing (goods receipt / purchase order lines for labels).
        $this->app->bindIf(LabelSources::class, NoLabelSources::class);
        // ST1: product and price-update imports (Imports module).
        $this->app->tag([ProductsImport::class, PriceUpdateImport::class], ImportHandler::TAG);
    }

    protected function permissions(): array
    {
        return [
            'products.view' => 'View products, prices and catalog reference data',
            'products.view_cost' => 'See purchase (cost) prices',
            'products.manage' => 'Create, edit, archive, restore and delete unused products and their images',
        ];
    }
}
