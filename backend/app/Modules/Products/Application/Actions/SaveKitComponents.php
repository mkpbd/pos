<?php

namespace App\Modules\Products\Application\Actions;

use App\Modules\Products\Application\Contracts\ProductDirectory;
use App\Modules\Products\Infrastructure\Models\ProductComponent;
use App\Modules\Products\Infrastructure\Models\ProductVariant;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * SC9: replaces a kit variant's bill of materials (an empty list removes it).
 *
 * The kit and every component are variants of standard, stock-tracked, non-serial products of
 * the organization (KIT_INVALID_PRODUCT). No nesting (KIT_NESTED): a kit cannot contain itself,
 * a component may not have components of its own, and a variant used as a component may not be
 * given components. Edits of the organization's bills of materials are serialized by an
 * advisory lock, so two concurrent edits cannot build a nest between them.
 */
class SaveKitComponents
{
    public const MAX_COMPONENTS = 50;

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly ProductDirectory $products,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  list<array{variant_id: string, quantity: string}>  $components
     *
     * @throws BusinessRuleViolation KIT_INVALID_PRODUCT, KIT_NESTED
     * @throws ValidationException
     */
    public function __invoke(ProductVariant $kit, array $components): void
    {
        $organizationId = $this->tenant->requireOrganization();
        $components = array_map(fn (array $c) => ['variant_id' => strtolower($c['variant_id']), 'quantity' => (string) $c['quantity']], array_values($components));

        if ($components !== []) {
            $this->validate($organizationId, $kit, $components);
        }

        DB::transaction(function () use ($organizationId, $kit, $components) {
            DB::select('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', ["product-components:{$organizationId}"]);

            if ($components !== []) {
                if (ProductComponent::query()->where('component_variant_id', $kit->id)->exists()) {
                    throw new BusinessRuleViolation('KIT_NESTED', 'This product is a component of another kit, so it cannot have components itself.', ['variant_id' => $kit->id]);
                }
                $nested = ProductComponent::query()->whereIn('kit_variant_id', array_column($components, 'variant_id'))->value('kit_variant_id');
                if ($nested !== null) {
                    throw new BusinessRuleViolation('KIT_NESTED', 'A kit cannot be a component of another kit.', ['variant_id' => $nested]);
                }
            }

            $before = ProductComponent::query()->where('kit_variant_id', $kit->id)->orderBy('sort')->lockForUpdate()->get();
            ProductComponent::query()->whereKey($before->modelKeys())->delete();
            foreach ($components as $i => $component) {
                ProductComponent::query()->create([
                    'organization_id' => $organizationId,
                    'kit_variant_id' => $kit->id,
                    'component_variant_id' => $component['variant_id'],
                    'quantity' => Decimal::round((string) $component['quantity'], 3),
                    'sort' => $i,
                ]);
            }

            $this->audit->record('products.kit_components_updated', $kit,
                old: ['components' => $before->map(fn (ProductComponent $c) => ['variant_id' => $c->component_variant_id, 'quantity' => (string) $c->quantity])->values()->all()],
                new: ['components' => array_map(fn (array $c) => ['variant_id' => $c['variant_id'], 'quantity' => Decimal::round((string) $c['quantity'], 3)], $components)],
            );
        });
    }

    /**
     * @param  list<array{variant_id: string, quantity: string}>  $components
     */
    private function validate(string $organizationId, ProductVariant $kit, array $components): void
    {
        $ids = array_map(fn (array $c) => strtolower($c['variant_id']), $components);
        if (count(array_unique($ids)) !== count($ids)) {
            throw ValidationException::withMessages(['components' => ['A component is listed twice; combine the quantities.']]);
        }
        if (count($components) > self::MAX_COMPONENTS) {
            throw ValidationException::withMessages(['components' => ['A kit can have at most '.self::MAX_COMPONENTS.' components.']]);
        }
        if (in_array(strtolower($kit->id), $ids, true)) {
            throw new BusinessRuleViolation('KIT_NESTED', 'A kit cannot contain itself.', ['variant_id' => $kit->id]);
        }

        $info = $this->products->variants($organizationId, [$kit->id, ...array_column($components, 'variant_id')]);
        $this->assertKitable($info[$kit->id] ?? null, $kit->id, 'The kit');

        $errors = [];
        foreach ($components as $i => $component) {
            $variant = $info[$component['variant_id']] ?? null;
            $this->assertKitable($variant, $component['variant_id'], 'A component');
            if (! $variant['allow_decimal'] && ! Decimal::isWhole((string) $component['quantity'])) {
                $errors["components.{$i}.quantity"] = [__(':product is counted in whole units (:unit).', ['product' => $variant['product_name'], 'unit' => $variant['unit_code']])];
            }
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }
    }

    /**
     * @param  array<string, mixed>|null  $variant
     */
    private function assertKitable(?array $variant, string $variantId, string $label): void
    {
        if ($variant === null) {
            throw new BusinessRuleViolation('KIT_INVALID_PRODUCT', "{$label} does not exist.", ['variant_id' => $variantId]);
        }
        if (! $variant['track_stock'] || $variant['track_serials']) {
            throw new BusinessRuleViolation('KIT_INVALID_PRODUCT', "{$variant['product_name']} cannot be part of a kit: kits and their components must be stocked products without serial numbers.", ['variant_id' => $variantId]);
        }
    }
}
