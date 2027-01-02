<?php

namespace App\Modules\Storefront\Application\Actions;

use App\Modules\Cms\Application\Contracts\BlogDirectory;
use App\Modules\Cms\Application\Contracts\BlogReferences;
use App\Modules\Media\Application\Contracts\MediaLibrary;
use App\Modules\OnlineCatalog\Application\Contracts\StorefrontCatalog;
use App\Modules\Promotions\Application\Contracts\CatalogPromotions;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\HtmlSanitizer;
use App\Modules\Shared\Application\Contracts\StorefrontContentVersion;
use App\Modules\Shared\Application\Support\Changes;
use App\Modules\Shared\Application\Support\Instants;
use App\Modules\Shared\Application\Support\TranslationInput;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Storefront\Domain\ScheduleWindow;
use App\Modules\Storefront\Domain\SectionPlacement;
use App\Modules\Storefront\Domain\SectionType;
use App\Modules\Storefront\Infrastructure\Models\Banner;
use App\Modules\Storefront\Infrastructure\Models\HomepageSection;
use App\Modules\Storefront\Infrastructure\Models\HomepageSectionItem;
use Illuminate\Support\Facades\DB;

/**
 * The homepage builder: save a section with its config and attached banners or hand-picked
 * products/categories/brands, duplicate, delete and reorder. A section's type never changes
 * after creation. New sections go last.
 *
 * SGP1: the product groups of the shop page are sections too (`placement` = shop, fixed after
 * creation); each page has its own order and its own limit.
 */
class ManageHomepageSections
{
    public function __construct(
        private readonly MediaLibrary $media,
        private readonly HtmlSanitizer $sanitizer,
        private readonly StorefrontCatalog $catalog,
        private readonly AuditTrail $audit,
        private readonly CatalogPromotions $promotions,
        private readonly BlogDirectory $blog,
    ) {}

    /**
     * @param  array<string, mixed>  $attributes  validated; `placement` on creation (default home); `config`, `banner_ids` and `item_ids` optional on update
     */
    public function save(HomepageSection $section, array $attributes): HomepageSection
    {
        $creating = ! $section->exists;
        $type = $creating ? SectionType::from($attributes['type']) : $section->type;
        $placement = $creating ? SectionPlacement::from($attributes['placement'] ?? SectionPlacement::Home->value) : $section->placement;
        unset($attributes['type'], $attributes['placement']);

        $attributes = Instants::normalize($attributes, ['starts_at', 'ends_at']);
        $bannerIds = array_key_exists('banner_ids', $attributes) ? array_values($attributes['banner_ids'] ?? []) : null;
        $itemIds = array_key_exists('item_ids', $attributes) ? array_values($attributes['item_ids'] ?? []) : null;
        unset($attributes['banner_ids'], $attributes['item_ids']);

        if (array_key_exists('translations', $attributes)) {
            $attributes['translations'] = TranslationInput::apply($section->translations, $attributes['translations'], array_keys($type->translatable()), ['body_html'], $this->sanitizer);
        }

        $configSent = array_key_exists('config', $attributes);
        if ($configSent || $creating) {
            $attributes['config'] = $this->prepareConfig($type, (array) ($attributes['config'] ?? []));
        }
        $config = $attributes['config'] ?? $type->normalize($section->config);
        if ($type->itemLimits() !== null && ($creating || $bannerIds !== null || $configSent)) {
            $this->checkBanners($type, $config, $bannerIds ?? $this->itemIds($section, HomepageSectionItem::TYPE_BANNER));
        }

        // Hand-picked records only exist while the source is `manual`.
        $manual = $type->manualItemLimits();
        if ($manual !== null && ($creating || $itemIds !== null || $configSent)) {
            if ($type->usesManualItems($config)) {
                $itemIds ??= $this->itemIds($section, $manual['type']);
                $this->checkManualItems($manual, $itemIds);
            } else {
                $itemIds = [];
            }
        } else {
            $itemIds = null;
        }

        return DB::transaction(function () use ($section, $attributes, $type, $placement, $bannerIds, $itemIds, $manual, $creating) {
            $before = $creating ? [] : $this->snapshot($section);

            if ($creating) {
                $this->assertRoom($placement);
                $section->placement = $placement;
                $section->type = $type;
                $section->sort_order = (int) HomepageSection::query()->where('placement', $placement)->max('sort_order') + 1;
            }
            $section->fill($attributes);
            ScheduleWindow::assertValid($section->starts_at, $section->ends_at);
            $section->save();

            if ($bannerIds !== null && $type->itemLimits() !== null) {
                $this->replaceItems($section, HomepageSectionItem::TYPE_BANNER, $bannerIds);
            }
            if ($itemIds !== null && $manual !== null) {
                $this->replaceItems($section, $manual['type'], $itemIds);
            }

            [$old, $new] = Changes::between($before, $this->snapshot($section));
            if ($creating || $new !== []) {
                $this->audit->record($creating ? 'homepage_section.created' : 'homepage_section.updated', $section, $old, $new);
            }

            return $section->load('items');
        });
    }

    /**
     * A disabled copy placed right after the original, so it can be edited before it goes live.
     */
    public function duplicate(HomepageSection $section): HomepageSection
    {
        return DB::transaction(function () use ($section) {
            $this->assertRoom($section->placement);
            HomepageSection::query()->where('placement', $section->placement)->where('sort_order', '>', $section->sort_order)->increment('sort_order');
            // Mass updates fire no model events: invalidate cached storefront reads (E12).
            app(StorefrontContentVersion::class)->bump(app(TenantContext::class)->requireOrganization());

            $copy = $section->replicate(['created_by', 'updated_by']);
            $copy->title = $section->title === null ? null : mb_substr($section->title.' (copy)', 0, 120);
            $copy->is_enabled = false;
            $copy->sort_order = $section->sort_order + 1;
            $copy->save();
            foreach ($section->items()->get()->groupBy('item_type') as $itemType => $items) {
                $this->replaceItems($copy, (string) $itemType, $items->pluck('item_id')->all());
            }

            $this->audit->record('homepage_section.duplicated', $copy, [], ['from' => $section->id]);

            return $copy->load('items');
        });
    }

    public function delete(HomepageSection $section): void
    {
        DB::transaction(function () use ($section) {
            $section->delete();
            $this->audit->record('homepage_section.deleted', $section, $this->snapshot($section));
        });
    }

    /**
     * @param  list<string>  $ids  every section id of the page, in the new order
     */
    public function reorder(array $ids, SectionPlacement $placement = SectionPlacement::Home): void
    {
        DB::transaction(function () use ($ids, $placement) {
            $existing = HomepageSection::query()->where('placement', $placement)->lockForUpdate()->pluck('id')->all();
            if (count($ids) !== count($existing) || array_diff($existing, $ids) !== []) {
                throw new BusinessRuleViolation('ORDER_MISMATCH', 'Send every section exactly once. Reload the list and try again.');
            }

            foreach (array_values($ids) as $position => $id) {
                HomepageSection::query()->whereKey($id)->update(['sort_order' => $position]);
            }
            // Mass updates fire no model events: invalidate cached storefront reads (E12).
            app(StorefrontContentVersion::class)->bump(app(TenantContext::class)->requireOrganization());
            $this->audit->record('homepage.reordered', null, [], ['placement' => $placement->value, 'ids' => array_values($ids)]);
        });
    }

    /**
     * SGP1: a new store starts with the automatic product groups on its shop page. Does nothing
     * once the page has a group of its own.
     */
    public function addStandardShopGroups(): void
    {
        if (HomepageSection::query()->where('placement', SectionPlacement::Shop)->exists()) {
            return;
        }
        foreach (SectionPlacement::SHOP_DEFAULTS as [$source, $title, $bangla]) {
            $this->save(new HomepageSection, [
                'placement' => SectionPlacement::Shop->value,
                'type' => SectionType::ProductCarousel->value,
                'title' => $title,
                'translations' => ['bn' => ['title' => $bangla]],
                'config' => ['source' => $source],
            ]);
        }
    }

    private function assertRoom(SectionPlacement $placement): void
    {
        if (HomepageSection::query()->where('placement', $placement)->count() >= $placement->maxSections()) {
            throw new BusinessRuleViolation('LIMIT_REACHED', $placement->limitMessage());
        }
    }

    /**
     * Normalizes the config, sanitizes rich text and checks referenced media and categories.
     *
     * @param  array<string, mixed>  $config
     * @return array<string, mixed>
     */
    private function prepareConfig(SectionType $type, array $config): array
    {
        $config = $type->normalize($config);

        if ($type === SectionType::RichText) {
            $config['body_html'] = $this->sanitizer->clean((string) $config['body_html']);
            if (trim(strip_tags($config['body_html'], '<img>')) === '') {
                throw new BusinessRuleViolation('CONTENT_EMPTY', 'The text block has no content left after removing unsupported formatting.');
            }
        }

        $mediaIds = $type->mediaIds($config);
        $missing = array_values(array_diff($mediaIds, $this->media->existing($mediaIds)));
        if ($missing !== []) {
            throw new BusinessRuleViolation('MEDIA_NOT_FOUND', 'Some selected images no longer exist in the media library.', ['media_ids' => $missing]);
        }

        $categoryIds = $type->categoryIds($config);
        $missing = array_values(array_diff($categoryIds, $this->catalog->existing('category', $categoryIds)));
        if ($missing !== []) {
            throw new BusinessRuleViolation('CATEGORY_NOT_FOUND', 'Some selected categories no longer exist.', ['category_ids' => $missing]);
        }

        // Hot deals: one countdown promotion, or null for every running flash sale.
        if ($type === SectionType::HotDeals && is_string($config['promotion_id']) && ! $this->promotions->isCountdownPromotion($config['promotion_id'])) {
            throw new BusinessRuleViolation('PROMOTION_NOT_FOUND', 'Choose an automatic promotion with a countdown (a flash sale).', ['promotion_id' => $config['promotion_id']]);
        }

        // Blog teaser (E11): one blog category, or null for every category.
        if ($type === SectionType::BlogPosts && is_string($config['category_id']) && $this->blog->existing(BlogReferences::CATEGORY, [$config['category_id']]) === []) {
            throw new BusinessRuleViolation('BLOG_CATEGORY_NOT_FOUND', 'The selected blog category no longer exists.', ['category_id' => $config['category_id']]);
        }

        return $config;
    }

    /**
     * @param  array<string, mixed>  $config
     * @param  list<string>  $bannerIds
     */
    private function checkBanners(SectionType $type, array $config, array $bannerIds): void
    {
        ['min' => $min, 'max' => $max] = $type->bannerLimits($config);
        if (count($bannerIds) < $min || count($bannerIds) > $max) {
            throw new BusinessRuleViolation('SECTION_ITEMS_INVALID', $min === $max
                ? "This layout needs exactly {$min} banners."
                : "Choose between {$min} and {$max} banners for this section.");
        }

        $found = Banner::query()->whereIn('id', $bannerIds)->where('placement', $type->bannerPlacement())->pluck('id')->all();
        $invalid = array_values(array_diff($bannerIds, $found));
        if ($invalid !== []) {
            throw new BusinessRuleViolation('BANNER_NOT_FOUND', 'Some selected banners do not exist or belong to another placement.', ['banner_ids' => $invalid]);
        }
    }

    /**
     * @param  array{type: string, min: int, max: int}  $limits
     * @param  list<string>  $ids
     */
    private function checkManualItems(array $limits, array $ids): void
    {
        ['type' => $itemType, 'min' => $min, 'max' => $max] = $limits;
        $noun = ['product' => 'products', 'category' => 'categories', 'brand' => 'brands'][$itemType];
        if (count($ids) < $min || count($ids) > $max) {
            throw new BusinessRuleViolation('SECTION_ITEMS_INVALID', "Choose between {$min} and {$max} {$noun} for this section.");
        }

        $missing = array_values(array_diff($ids, $this->catalog->existing($itemType, $ids)));
        if ($missing !== []) {
            throw new BusinessRuleViolation(strtoupper($itemType).'_NOT_FOUND', "Some selected {$noun} no longer exist.", [$itemType.'_ids' => $missing]);
        }
    }

    /**
     * @param  list<string>  $ids
     */
    private function replaceItems(HomepageSection $section, string $itemType, array $ids): void
    {
        $section->items()->where('item_type', $itemType)->delete();
        app(StorefrontContentVersion::class)->bump($section->organization_id);
        foreach (array_values($ids) as $position => $id) {
            HomepageSectionItem::query()->create([
                'section_id' => $section->id,
                'item_type' => $itemType,
                'item_id' => $id,
                'sort_order' => $position,
            ]);
        }
    }

    /**
     * @return list<string>
     */
    private function itemIds(HomepageSection $section, string $itemType): array
    {
        return $section->exists ? $section->items()->where('item_type', $itemType)->pluck('item_id')->all() : [];
    }

    /**
     * @return array<string, mixed>
     */
    private function snapshot(HomepageSection $section): array
    {
        $manual = $section->type->manualItemLimits();

        return [
            'placement' => $section->placement->value,
            'type' => $section->type->value,
            'title' => $section->title,
            'subtitle' => $section->subtitle,
            'config_hash' => hash('xxh128', (string) json_encode($section->config)),
            'banner_ids' => $this->itemIds($section, HomepageSectionItem::TYPE_BANNER),
            'item_ids' => $manual === null ? [] : $this->itemIds($section, $manual['type']),
            'is_enabled' => $section->is_enabled,
            'starts_at' => $section->starts_at?->toIso8601String(),
            'ends_at' => $section->ends_at?->toIso8601String(),
            'translations_hash' => $section->translations === null ? null : hash('xxh128', (string) json_encode($section->translations)),
        ];
    }
}
