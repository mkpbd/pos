<?php

namespace App\Modules\Storefront\Presentation\Http\Controllers;

use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Storefront\Application\Actions\ManageHomepageSections;
use App\Modules\Storefront\Domain\SectionPlacement;
use App\Modules\Storefront\Infrastructure\Models\HomepageSection;
use App\Modules\Storefront\Presentation\Http\Requests\SaveHomepageSectionRequest;
use App\Modules\Storefront\Presentation\Http\Support\ContentPresenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class HomepageSectionController
{
    /**
     * List homepage sections
     *
     * In display order, with `state`: `live`, `disabled`, `scheduled` or `expired`.
     * `?placement=shop` lists the product groups of the shop page instead (SGP1).
     */
    public function index(Request $request): JsonResponse
    {
        $request->validate(['placement' => ['sometimes', Rule::enum(SectionPlacement::class)]]);

        return $this->sectionsOn($request->enum('placement', SectionPlacement::class) ?? SectionPlacement::Home);
    }

    /**
     * Section types
     *
     * The types the builder offers, with the banner placement they show, item limits and default config.
     */
    public function types(): JsonResponse
    {
        return ApiResponse::success(ContentPresenter::types());
    }

    public function show(HomepageSection $section): JsonResponse
    {
        return ApiResponse::success(ContentPresenter::section($section->load('items')));
    }

    /**
     * Add a section
     *
     * Goes last. Banner sections take `banner_ids` (banners of the type's placement, in order).
     * Rich text is sanitized. Validation of `config` depends on `type`. `placement` = `shop`
     * adds a product group to the shop page: type `product_carousel`, with a title (SGP1).
     */
    public function store(SaveHomepageSectionRequest $request, ManageHomepageSections $sections): JsonResponse
    {
        return ApiResponse::created(ContentPresenter::section($sections->save(new HomepageSection, $request->validated())));
    }

    public function update(SaveHomepageSectionRequest $request, HomepageSection $section, ManageHomepageSections $sections): JsonResponse
    {
        return ApiResponse::success(ContentPresenter::section($sections->save($section, $request->validated())));
    }

    /**
     * Duplicate a section
     *
     * A disabled copy right after the original.
     */
    public function duplicate(HomepageSection $section, ManageHomepageSections $sections): JsonResponse
    {
        return ApiResponse::created(ContentPresenter::section($sections->duplicate($section)));
    }

    public function destroy(HomepageSection $section, ManageHomepageSections $sections): JsonResponse
    {
        $sections->delete($section);

        return ApiResponse::noContent();
    }

    /**
     * Reorder sections
     *
     * Every section id of the page (`placement`, default `home`) exactly once, in the new order.
     */
    public function reorder(Request $request, ManageHomepageSections $sections): JsonResponse
    {
        $data = $request->validate([
            'placement' => ['sometimes', Rule::enum(SectionPlacement::class)],
            'ids' => ['present', 'array', 'max:'.SectionPlacement::Home->maxSections()],
            'ids.*' => ['uuid', 'distinct'],
        ]);
        $placement = SectionPlacement::from($data['placement'] ?? SectionPlacement::Home->value);
        $sections->reorder($data['ids'], $placement);

        return $this->sectionsOn($placement);
    }

    private function sectionsOn(SectionPlacement $placement): JsonResponse
    {
        return ApiResponse::success(HomepageSection::query()->placedOn($placement)->with('items')->get()
            ->map(fn (HomepageSection $s) => ContentPresenter::section($s))->all());
    }
}
