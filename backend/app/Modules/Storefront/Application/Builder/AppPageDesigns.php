<?php

namespace App\Modules\Storefront\Application\Builder;

use App\Modules\Shared\Application\Contracts\AppDesigns;
use App\Modules\Shared\Application\Localization\LocaleContext;
use App\Modules\Storefront\Domain\Builder\AppElementProps;
use App\Modules\Storefront\Domain\Builder\AppPages;
use App\Modules\Storefront\Domain\Builder\AppStyleSchema;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use Illuminate\Contracts\Auth\Access\Authorizable;

/**
 * U1: the designs of application (admin) pages — which are published (the session bootstrap), the
 * render payload staff pages are drawn with, and the designer's list of pages.
 */
final class AppPageDesigns implements AppDesigns
{
    public function __construct(
        private readonly BuilderPageRenderer $renderer,
        private readonly LocaleContext $locale,
    ) {}

    public function published(?string $organizationId): ?array
    {
        if (! BuilderAccess::enabled()) {
            return null;
        }
        if ($organizationId === null) {
            return [];
        }
        $versions = BuilderDocument::query()->withoutGlobalScope('organization')
            ->where('organization_id', $organizationId)
            ->where('kind', BuilderDocument::KIND_APP)
            ->whereNotNull('published_version_id')
            ->with('publishedVersion:id,number')
            ->get(['id', 'key', 'published_version_id'])
            ->mapWithKeys(fn (BuilderDocument $document) => [substr($document->key, strlen(AppPages::PREFIX)) => (int) $document->publishedVersion?->number])
            ->all();
        if ($versions === []) {
            return [];
        }
        ksort($versions);

        // A page that left the application has no design to show.
        return array_intersect_key($versions, AppPages::all());
    }

    public function styles(?string $organizationId): ?array
    {
        if ($organizationId === null || ! BuilderAccess::enabled()) {
            return null;
        }
        $version = BuilderDocument::query()->withoutGlobalScope('organization')
            ->where('organization_id', $organizationId)
            ->where('kind', BuilderDocument::KIND_APP_STYLES)
            ->with('publishedVersion:id,content')
            ->first(['id', 'published_version_id'])?->publishedVersion;
        $styles = AppStyleSchema::normalize($version->content ?? []);

        return $styles === AppStyleSchema::defaults() ? null : $styles;
    }

    /**
     * The published design of a page of the signed-in user's organization in a language, or null
     * when it has none (or application designs are switched off).
     *
     * @return array<string, mixed>|null
     */
    public function render(string $page, string $locale): ?array
    {
        if (! BuilderAccess::enabled() || AppPages::find($page) === null) {
            return null;
        }
        $document = BuilderDocument::query()->where('kind', BuilderDocument::KIND_APP)->where('key', AppPages::PREFIX.$page)
            ->with('publishedVersion')->first();
        $version = $document?->publishedVersion;
        if ($version === null) {
            return null;
        }
        $content = self::current($version->content, $page);

        return $this->locale->runAs($locale, fn () => $this->renderer->render($document, $content, $version->number, 'published'));
    }

    /**
     * Every page that can be designed and that the user may open, with its design's document.
     *
     * @return list<array{page: string, title: string, route: string, document: ?BuilderDocument}>
     */
    public function pages(Authorizable $user): array
    {
        $documents = BuilderDocument::query()->where('kind', BuilderDocument::KIND_APP)->with('publishedVersion')->get()->keyBy('key');
        $pages = [];
        foreach (AppPages::all() as $id => $page) {
            if (BuilderAccess::allowsPage($user, $id)) {
                $pages[] = ['page' => $id, 'title' => $page['title'], 'route' => $page['route'], 'document' => $documents->get(AppPages::PREFIX.$id)];
            }
        }

        return $pages;
    }

    /**
     * The content with today's ids of parts and fields that were renamed in the code after it was
     * published (AppPages `was`).
     *
     * @param  array<string, mixed>  $node  the content, or a section, column or element of it
     * @return array<string, mixed>
     */
    private static function current(array $node, string $page): array
    {
        if (($node['type'] ?? null) === 'app_part') {
            return AppElementProps::current($node, $page);
        }
        foreach (['sections', 'columns', 'elements'] as $children) {
            if (is_array($node[$children] ?? null)) {
                $node[$children] = array_map(fn (array $child) => self::current($child, $page), $node[$children]);
            }
        }

        return $node;
    }
}
