<?php

namespace App\Modules\Products\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\ChangesStorefrontContent;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * MC1: a category a product is shown in besides its main one (`Product::$category_id`).
 * Never holds the main category itself, and a product without a main category has none.
 *
 * @property string $id
 * @property string $organization_id
 * @property string $product_id
 * @property string $category_id
 */
#[Fillable(['organization_id', 'product_id', 'category_id'])]
class ProductExtraCategory extends Model
{
    use BelongsToOrganization, ChangesStorefrontContent, HasUuids;

    public $timestamps = false;
}
