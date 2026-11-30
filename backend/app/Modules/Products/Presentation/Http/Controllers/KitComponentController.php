<?php

namespace App\Modules\Products\Presentation\Http\Controllers;

use App\Modules\Products\Application\Actions\SaveKitComponents;
use App\Modules\Products\Application\Contracts\ProductDirectory;
use App\Modules\Products\Application\Contracts\VariantStock;
use App\Modules\Products\Infrastructure\Models\ProductComponent;
use App\Modules\Products\Infrastructure\Models\ProductVariant;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * SC9: a kit variant's bill of materials.
 */
class KitComponentController
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly ProductDirectory $products,
        private readonly VariantStock $stock,
    ) {}

    /**
     * Kit components
     *
     * The components of a kit variant in order. With `products.view_cost`, each row's
     * `average_cost` (organization-wide, or in `store_id`) and `kit_cost_estimate` = Σ quantity ×
     * average cost; both null otherwise.
     */
    public function show(Request $request, string $variant): JsonResponse
    {
        $request->validate(['store_id' => ['sometimes', 'uuid']]);

        return ApiResponse::success($this->present($request, ProductVariant::query()->findOrFail($variant)));
    }

    /**
     * Replace kit components
     *
     * `components: [{variant_id, quantity}]` (up to 50) replaces the whole set; an empty list
     * removes the bill of materials. 422 KIT_INVALID_PRODUCT (service, untracked or serial
     * products), KIT_NESTED (a kit inside a kit, or the kit itself).
     */
    public function update(Request $request, string $variant, SaveKitComponents $save): JsonResponse
    {
        $data = $request->validate([
            'components' => ['present', 'array', 'max:'.SaveKitComponents::MAX_COMPONENTS],
            'components.*.variant_id' => ['required', 'uuid', 'distinct:ignore_case'],
            'components.*.quantity' => ['required', 'regex:/^\d{1,15}(\.\d{1,3})?$/', 'not_regex:/^0+(\.0+)?$/'],
        ], [
            'components.*.variant_id.distinct' => 'A component is listed twice; combine the quantities.',
            'components.*.quantity.regex' => 'Enter a quantity above zero with up to 3 decimals.',
            'components.*.quantity.not_regex' => 'Enter a quantity above zero with up to 3 decimals.',
        ]);
        $kit = ProductVariant::query()->findOrFail($variant);
        $save($kit, $data['components']);

        return ApiResponse::success($this->present($request, $kit));
    }

    /**
     * @return array<string, mixed>
     */
    private function present(Request $request, ProductVariant $kit): array
    {
        /** @var TenantUser $user */
        $user = $request->user();
        $components = $kit->components()->get();
        $ids = $components->pluck('component_variant_id')->all();
        $info = $this->products->variants($this->tenant->requireOrganization(), $ids);
        $costs = $user->can('products.view_cost') ? $this->stock->averageCosts($user, $ids, $request->query('store_id')) : null;

        $estimate = '0';
        $rows = $components->map(function (ProductComponent $c) use ($info, $costs, &$estimate) {
            $variant = $info[$c->component_variant_id] ?? null;
            $cost = $costs === null ? null : ($costs[$c->component_variant_id] ?? '0.0000');
            if ($cost !== null) {
                $estimate = Decimal::add($estimate, Decimal::mul((string) $c->quantity, $cost, 8), 8);
            }

            return [
                'component_variant_id' => $c->component_variant_id,
                'product_id' => $variant['product_id'] ?? null,
                'product_name' => $variant['product_name'] ?? null,
                'variant_name' => $variant['variant_name'] ?? null,
                'sku' => $variant['sku'] ?? null,
                'quantity' => $c->quantity,
                'unit' => $variant['unit_code'] ?? null,
                'average_cost' => $cost,
            ];
        })->values()->all();

        return [
            'kit_variant_id' => $kit->id,
            'components' => $rows,
            'kit_cost_estimate' => $costs === null || $rows === [] ? null : Decimal::round($estimate, 2),
        ];
    }
}
