<?php

namespace App\Modules\Storefront\Application\Queries;

use App\Modules\OnlineCatalog\Application\Contracts\StorefrontCatalog;
use App\Modules\Shared\Application\Contracts\StorefrontContentVersion;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Storefront\Domain\SectionPlacement;
use App\Modules\Storefront\Infrastructure\Models\HomepageSection;
use Illuminate\Database\Eloquent\Collection;

/**
 * SGP1: the product groups above the full list of the shop page ("Popular products", "New
 * arrivals", a category, hand-picked products), in order, each with its products as listing
 * cards and the page its "View all" link opens. Groups that are switched off, out of schedule or
 * without products are left out. Cached per language like the homepage.
 */
class StorefrontShopGroups
{
    public function __construct(
        private readonly SectionContentResolver $sections,
        private readonly StorefrontCatalog $catalog,
        private readonly StorefrontContentVersion $version,
        private readonly TenantContext $tenant,
        private readonly ContentSchedule $schedule,
    ) {}

    /**
     * @return array{groups: list<array{id: string, title: ?string, subtitle: ?string, view_all_url: ?string, products: list<array<string, mixed>>}>}
     */
    public function build(): array
    {
        return $this->version->remember(
            $this->tenant->requireOrganization(),
            'shop-groups',
            fn () => ['groups' => $this->compute()],
            fn () => $this->schedule->nextChange(),
        );
    }

    /**
     * How many groups are switched on now, whether or not they have products (the bootstrap's
     * `shop_groups`: the shop page asks for the groups, and keeps room for them, only when there are any).
     */
    public function liveCount(): int
    {
        return $this->live()->count();
    }

    /**
     * @return list<array{id: string, title: ?string, subtitle: ?string, view_all_url: ?string, products: list<array<string, mixed>>}>
     */
    private function compute(): array
    {
        $sections = $this->live()->load('items')->map(function (HomepageSection $s) {
            $input = $s->contentInput();
            // Hand-picked products are all shown: the editor offers no number for them.
            if (($input['config']['source'] ?? null) === 'manual') {
                $input['config']['limit'] = count($input['items']);
            }

            return $input;
        })->values()->all();
        $content = $this->sections->resolve($sections, false);

        $categories = $this->catalog->visibleCategories(array_values(array_unique(array_filter(
            array_map(fn (array $group) => $group['config']['category_id'], $content),
        ))));

        return array_values(array_map(fn (array $group) => [
            'id' => $group['id'],
            'title' => $group['title'],
            'subtitle' => $group['subtitle'],
            'view_all_url' => $group['config']['view_all_url'] ?: $this->defaultUrl($group['config'], $categories),
            'products' => $group['products'],
        ], $content));
    }

    /**
     * @return Collection<int, HomepageSection>
     */
    private function live(): Collection
    {
        return HomepageSection::query()->placedOn(SectionPlacement::Shop)->get()
            ->filter(fn (HomepageSection $s) => $s->scheduleState() === 'live');
    }

    /**
     * The store page that lists the same products, when there is one: featured and hand-picked
     * products have none, nor has a category that is hidden in the store.
     *
     * @param  array<string, mixed>  $config  normalized
     * @param  array<string, array{slug: string, name: string}>  $categories  visible ones by id
     */
    private function defaultUrl(array $config, array $categories): ?string
    {
        return match ($config['source']) {
            'best_sellers' => '/shop?sort=popularity',
            'new_arrivals' => '/shop?sort=latest',
            'on_sale' => '/shop?on_sale=1',
            'category' => isset($categories[$config['category_id']]) ? '/category/'.$categories[$config['category_id']]['slug'] : null,
            default => null,
        };
    }
}
