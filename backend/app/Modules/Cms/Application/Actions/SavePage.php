<?php

namespace App\Modules\Cms\Application\Actions;

use App\Modules\Cms\Application\Contracts\PageDesigns;
use App\Modules\Cms\Application\Contracts\PageReferences;
use App\Modules\Cms\Domain\PageCss;
use App\Modules\Cms\Domain\PageStatus;
use App\Modules\Cms\Infrastructure\Models\CmsPage;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\HtmlCodeSanitizer;
use App\Modules\Shared\Application\Contracts\HtmlSanitizer;
use App\Modules\Shared\Application\Events\PublicAddressChanged;
use App\Modules\Shared\Application\Support\Changes;
use App\Modules\Shared\Application\Support\Instants;
use App\Modules\Shared\Application\Support\TranslationInput;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Storefront\Domain\CustomCssPolicy;
use Illuminate\Contracts\Container\Container;
use Illuminate\Support\Facades\DB;

/**
 * Creates, updates and deletes content pages. The body is sanitized on every save;
 * publishing without a date publishes now.
 *
 * RP CP1: a page in HTML mode (`html_mode`) is written as code and sanitized with the wider
 * {@see HtmlCodeSanitizer}; switching the mode, or changing an HTML-mode body (base or
 * translated), needs storefront.custom_html (`$mayEditHtml`, 403 CUSTOM_HTML_FORBIDDEN).
 * Switching the mode re-cleans the stored bodies for the new mode. CP2: `custom_css` (the
 * page's own CSS, scoped to its body by the store) needs storefront.custom_css to change
 * (`$mayEditCss`, 403 CUSTOM_CSS_FORBIDDEN) and passes the theme's CustomCssPolicy plus
 * {@see PageCss} (422 CUSTOM_CSS_REJECTED).
 */
class SavePage
{
    /** E12b: translatable texts with the limits of their base fields. */
    public const TRANSLATABLE = [
        'title' => ['max:160'],
        'body_html' => ['max:200000'],
        'seo_title' => ['max:160'],
        'seo_description' => ['max:300'],
    ];

    public function __construct(
        private readonly HtmlSanitizer $sanitizer,
        private readonly HtmlCodeSanitizer $codeSanitizer,
        private readonly AuditTrail $audit,
        private readonly Container $container,
        private readonly PageDesigns $designs,
    ) {}

    /**
     * @param  array<string, mixed>  $attributes  validated
     */
    public function save(CmsPage $page, array $attributes, bool $mayEditHtml = false, bool $mayEditCss = false): CmsPage
    {
        $attributes = Instants::normalize($attributes, ['published_at']);

        return DB::transaction(function () use ($page, $attributes, $mayEditHtml, $mayEditCss) {
            $creating = ! $page->exists;
            $before = $creating ? [] : $this->snapshot($page);

            $wasHtml = (bool) $page->html_mode;
            $htmlMode = array_key_exists('html_mode', $attributes) ? (bool) $attributes['html_mode'] : $wasHtml;
            if ($htmlMode !== $wasHtml) {
                if (! $mayEditHtml) {
                    throw $this->htmlForbidden();
                }
                // The stored bodies are cleaned again for the new mode.
                $attributes['body_html'] = array_key_exists('body_html', $attributes) ? $attributes['body_html'] : $page->body_html;
                if (! array_key_exists('translations', $attributes)) {
                    $attributes['translations'] = array_map(fn (array $texts) => ['body_html' => $texts['body_html']], array_filter($page->translations ?? [], fn (array $texts) => isset($texts['body_html'])));
                }
            }
            $attributes['html_mode'] = $htmlMode;
            $sanitizer = $htmlMode ? $this->codeSanitizer : $this->sanitizer;

            if (array_key_exists('body_html', $attributes)) {
                $body = $attributes['body_html'] === null ? '' : $sanitizer->clean((string) $attributes['body_html']);
                $attributes['body_html'] = $body === '' ? null : $body;
            }
            if (isset($attributes['slug'])) {
                $attributes['slug'] = mb_strtolower($attributes['slug']);
            }
            if (array_key_exists('translations', $attributes)) {
                $attributes['translations'] = TranslationInput::apply($page->translations, $attributes['translations'], array_keys(self::TRANSLATABLE), ['body_html'], $sanitizer);
            }
            // Sending an HTML-mode body back unchanged is fine; changing it needs custom HTML.
            if ($htmlMode && ! $mayEditHtml && $this->bodiesChange($page, $attributes)) {
                throw $this->htmlForbidden();
            }

            if (array_key_exists('custom_css', $attributes)) {
                $css = $attributes['custom_css'] === null || trim((string) $attributes['custom_css']) === '' ? null : (string) $attributes['custom_css'];
                if ($css !== $page->custom_css) {
                    if (! $mayEditCss) {
                        throw new BusinessRuleViolation('CUSTOM_CSS_FORBIDDEN', 'Only people allowed to edit custom CSS can change the page CSS.', status: 403);
                    }
                    if ($css !== null) {
                        CustomCssPolicy::assertAllowed($css);
                        PageCss::assertScopable($css);
                    }
                }
                $attributes['custom_css'] = $css;
            }

            $page->fill($attributes);
            if ($page->status === PageStatus::Published && $page->published_at === null) {
                $page->published_at = now()->toImmutable();
            }
            $page->save();
            // B16: an automatic redirect from the old address (Storefront).
            PublicAddressChanged::dispatchFor($page->organization_id, '/pages/', $before['slug'] ?? null, $page->slug);

            [$old, $new] = Changes::between($before, $this->snapshot($page));
            if ($creating || $new !== []) {
                $this->audit->record($creating ? 'cms_page.created' : 'cms_page.updated', $page, $old, $new);
            }

            return $page;
        });
    }

    /**
     * Whether a builder design of the page was deleted with it (B22a).
     */
    public function delete(CmsPage $page): bool
    {
        /** @var iterable<PageReferences> $references */
        $references = $this->container->tagged(PageReferences::TAG);
        foreach ($references as $reference) {
            if ($reference->uses($page->id)) {
                throw new BusinessRuleViolation('IN_USE', 'A menu still links to this page. Remove the link first.');
            }
        }

        // B22a: the page's builder design goes with it, all or nothing.
        return DB::transaction(function () use ($page) {
            $designRemoved = $this->designs->deleteForPage($page->id);
            $page->delete();
            $this->audit->record('cms_page.deleted', $page, $this->snapshot($page), context: $designRemoved ? ['design_removed' => true] : []);

            return $designRemoved;
        });
    }

    /**
     * Whether the (already cleaned) bodies in `$attributes` differ from the stored ones.
     *
     * @param  array<string, mixed>  $attributes
     */
    private function bodiesChange(CmsPage $page, array $attributes): bool
    {
        if (array_key_exists('body_html', $attributes) && $attributes['body_html'] !== $page->body_html) {
            return true;
        }
        if (! array_key_exists('translations', $attributes)) {
            return false;
        }
        $bodies = function (?array $translations): array {
            $list = array_filter(array_map(fn (array $texts) => $texts['body_html'] ?? null, $translations ?? []));
            ksort($list);

            return $list;
        };

        return $bodies($attributes['translations']) !== $bodies($page->translations);
    }

    private function htmlForbidden(): BusinessRuleViolation
    {
        return new BusinessRuleViolation('CUSTOM_HTML_FORBIDDEN', 'Only people allowed to use custom HTML can write a page as HTML code or change its code.', status: 403);
    }

    /**
     * @return array<string, mixed>
     */
    private function snapshot(CmsPage $page): array
    {
        return [
            'slug' => $page->slug,
            'title' => $page->title,
            'template' => $page->template->value,
            'status' => $page->status->value,
            'published_at' => $page->published_at?->toIso8601String(),
            'seo_title' => $page->seo_title,
            'seo_description' => $page->seo_description,
            // The body itself is too large for the audit log; record that it changed.
            'body_hash' => $page->body_html === null ? null : hash('xxh128', $page->body_html),
            'translations_hash' => $page->translations === null ? null : hash('xxh128', (string) json_encode($page->translations)),
            // RP: the mode, and a hash of the page CSS (like the body).
            'html_mode' => (bool) $page->html_mode,
            'css_hash' => $page->custom_css === null ? null : hash('xxh128', $page->custom_css),
        ];
    }
}
