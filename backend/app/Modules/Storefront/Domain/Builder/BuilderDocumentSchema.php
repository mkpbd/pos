<?php

namespace App\Modules\Storefront\Domain\Builder;

use App\Modules\Shared\Application\Localization\LocaleContext;
use App\Modules\Shared\Domain\VideoUrl;
use App\Modules\Storefront\Domain\LinkTarget;
use App\Modules\Storefront\Domain\SectionConfigRules;
use App\Modules\Storefront\Domain\SectionType;
use DateTimeImmutable;
use Illuminate\Support\Facades\Validator;

/**
 * Builder document format v1 (B1): `{schema_version: 1, sections: Section[]}` with sections →
 * columns → elements (+ one level of `inner_row`). normalize() is pure (no database): it
 * checks structure, limits, ids, props and translations, normalizes styles (StyleSchema) and
 * returns the canonical document — every node with all its keys, unknown keys dropped — or
 * throws InvalidBuilderDocument listing every problem with its path and node id.
 * normalize(normalize(x)) === normalize(x). Ownership of referenced ids is checked
 * separately (Application\Builder\BuilderReferences), rich text is sanitized on save.
 *
 * B6: the B6 elements' props (B6ElementProps) with list translations `<list>.<item id>.<field>`;
 * sections may set `sticky` (at most one per document; pages, CMS pages and zones) and
 * `shape_top` / `shape_bottom` dividers — kept only when set, so older documents normalize
 * unchanged; sections and inner rows may have a `background.video` (StyleSchema).
 *
 * B8a: the B8a elements' props (B8ElementProps) with nested list translations
 * (`plans.<plan id>.features.<feature id>.text`, `rows.<row id>.cells.<column id>.text`).
 *
 * B8b: context `popup` (popup documents) — the document gains a `popup` settings object
 * (PopupSettings; `{schema_version, popup, sections}`), buttons there may have `action: dismiss`;
 * the `form` element (B8ElementFormProps).
 *
 * B9: a section-level `global_section` reference `{id, type: "global_section", ref, hidden,
 * schedule}` in pages, content pages, shop areas, the header and the footer (whether the global
 * exists, is the organization's and fits the context is BuilderReferences' check); a global
 * section's own content (`$global`) is exactly one section, without references, `seo` or
 * `sticky`. Pages and content pages may carry `seo` (search & sharing, see seo()), kept only
 * when set so older documents normalize unchanged.
 *
 * B12: any document may carry `device_order` (the order of sections and of a column's elements
 * on tablets and phones, DeviceOrder) — canonical, kept only when set.
 *
 * B13: sections, global section references and elements may carry `audience` (AudienceRules);
 * pages, content pages and shop areas may carry `experiments` and their top-level sections an
 * `experiment` version (Experiments) — all kept only when set.
 *
 * B18: motion studio — the document may carry `motion_theme` (MOTION_THEMES); heading, text and
 * call-to-action elements a `text_effect`, product listing elements a `card_hover`, section shape
 * dividers an `animate` (and two more shapes); StyleSchema knows the new entrances, easings, loops
 * and hover effects. All kept only when set, so older documents normalize unchanged.
 *
 * B19: scroll stories — StyleSchema knows `style.base.scroll`; sections may set
 * `background_scroll` (needs a background image; replaces the parallax), pictures `ken_burns`
 * (+ `ken_burns_direction`), the document `scroll_progress` (pages, content pages, templates);
 * the scroll_story and horizontal_gallery elements (B19ElementProps). All kept only when set.
 *
 * B20: animated graphics — the animated_icon and illustration elements (B20ElementProps);
 * StyleSchema knows `style.base.background_fx` (sections and inner rows), kept only when set.
 *
 * B22b: the product page layout — context `product` (ProductElementProps; the buy block at most
 * once, the document's `quick_buy_bar`).
 *
 * B14: store page templates — context `template:<key>` (contextOf(`template:<key>`)): what a
 * page may hold (globals, sticky, audiences, A/B tests; no `seo`) plus the template's main part
 * (ElementRegistry::TEMPLATE_CORE) at most once (TEMPLATE_CORE_DUPLICATE; publishing needs it
 * exactly once), and `dynamic_text` fields of that template (B14ElementProps). Plain `template`
 * accepts any template's parts and fields (section templates checked for where they fit).
 *
 * U1: designs of application (admin) pages — context `app:<page>` (AppPages): plain content
 * (ElementRegistry::APP_ELEMENTS) and the page's own parts (`app_part`, AppElementProps), each at
 * most once and none beside the page as a whole (APP_PART_DUPLICATE); no audiences, A/B tests, global sections, sticky sections or
 * background videos. What publishing needs of the parts: appPartErrors().
 */
final class BuilderDocumentSchema
{
    public const SCHEMA_VERSION = 1;

    public const MAX_SECTIONS = 60;

    /** Sections + columns + elements. */
    public const MAX_NODES = 400;

    /** Encoded JSON size. */
    public const MAX_BYTES = 262144;

    public const MAX_COLUMNS = 6;

    public const MAX_ELEMENTS_PER_COLUMN = 40;

    public const COLUMN_WIDTH = [5, 100];

    public const ID_PATTERN = '^[a-z][a-z0-9_-]{1,31}$';

    public const ANCHOR_PATTERN = '^[a-z][a-z0-9-]{0,59}$';

    public const SECTION_LAYOUTS = ['boxed', 'full', 'full-bleed'];

    public const DEVICES = ['desktop', 'tablet', 'mobile'];

    /** U3: what the editor notes on an item for itself (marks()); never sent to visitors. */
    public const MARKS = ['name', 'locked'];

    public const NAME_MAX = 60;

    /** B6: section shape dividers (`shape_top` / `shape_bottom`); B18 adds layered waves and a blob. */
    public const SHAPES = ['wave', 'curve', 'tilt', 'triangle', 'zigzag', 'layered_waves', 'blob'];

    /** B18: how a shape divider moves (`animate`, kept only when not `none`). */
    public const SHAPE_ANIMATIONS = ['none', 'flow', 'drift', 'pulse'];

    /**
     * B18: the motion theme last applied to the document (`motion_theme`, any context; a label
     * only — the motion itself lives on the nodes). Kept only when set.
     */
    public const MOTION_THEMES = ['calm', 'lively', 'festive', 'premium', 'minimal'];

    /**
     * B19: a section's background image moving with the scroll (`background_scroll`, kept only
     * when not `none` and the section has a background image; it replaces the parallax).
     */
    public const BACKGROUND_SCROLLS = ['none', 'zoom_in', 'zoom_out', 'pan_up', 'pan_down'];

    /** B19: the page reading progress bar (`scroll_progress`) — where it may be, and its options. */
    public const SCROLL_PROGRESS_CONTEXTS = ['page', 'cms', 'template'];

    public const SCROLL_PROGRESS_POSITIONS = ['top', 'bottom'];

    public const SCROLL_PROGRESS_COLOR_ROLES = ['primary', 'accent', 'secondary'];

    /** B19: the bar's thickness, px. */
    public const SCROLL_PROGRESS_THICKNESS = [2, 6];

    public const SCROLL_PROGRESS_DEFAULTS = ['position' => 'top', 'color_role' => 'primary', 'thickness' => 3];

    /** B6: a shape divider's height, px. */
    public const SHAPE_HEIGHT = [16, 200];

    /** B6: the contexts where a section may be sticky (at most one per document; B14: templates too). */
    public const STICKY_CONTEXTS = ['page', 'cms', 'zone', 'template', 'product'];

    /**
     * B22b: the product page layout (context `product`, keys `product_layout` and
     * `product_layout@…`): its buy block at most once (PRODUCT_BUY_DUPLICATE), and the document
     * setting `quick_buy_bar` (bool, kept only when set; absent = on).
     */
    public const PRODUCT_LAYOUT_PREFIX = 'product_layout';

    public const PRODUCT_BUY_DUPLICATE = 'PRODUCT_BUY_DUPLICATE';

    /** B14: a store page template's document key prefix (`template:<key>`). */
    public const TEMPLATE_PREFIX = 'template:';

    /** B14: the error codes of a template's main part (more than once; missing on publish). */
    public const CORE_DUPLICATE = 'TEMPLATE_CORE_DUPLICATE';

    public const CORE_MISSING = 'TEMPLATE_CORE_MISSING';

    /**
     * B23c: the cart / checkout templates' safety codes (safePageErrors) — an element with code,
     * an embed or a form; a global section; an A/B test; a background video.
     */
    public const SAFE_ELEMENT = 'CHECKOUT_ELEMENT_NOT_ALLOWED';

    public const SAFE_GLOBAL = 'CHECKOUT_GLOBAL_NOT_ALLOWED';

    public const SAFE_EXPERIMENT = 'CHECKOUT_EXPERIMENT_NOT_ALLOWED';

    public const SAFE_EMBED = 'CHECKOUT_EMBED_NOT_ALLOWED';

    /** B23c: the cart / checkout main part shows only at some times, to some visitors or on some devices. */
    public const CORE_CONDITIONAL = 'TEMPLATE_CORE_CONDITIONAL';

    /** CB1: a checkout design holds the whole form in one piece and parts of it as well. */
    public const PARTS_MIXED = 'CHECKOUT_PARTS_MIXED';

    /** OP1: an order page design holds the whole order summary and parts of it as well. */
    public const ORDER_PARTS_MIXED = 'ORDER_PARTS_MIXED';

    /** CP1: a cart design holds the whole cart in one piece and parts of it as well. */
    public const CART_PARTS_MIXED = 'CART_PARTS_MIXED';

    /** LP1: a listing page design holds the whole product listing in one piece and parts of it as well. */
    public const LISTING_PARTS_MIXED = 'LISTING_PARTS_MIXED';

    /** PP1: a blog post design holds the whole post in one piece and parts of it as well. */
    public const POST_PARTS_MIXED = 'POST_PARTS_MIXED';

    /** PP1: a "page not found" design holds the whole message in one piece and parts of it as well. */
    public const NOT_FOUND_PARTS_MIXED = 'NOT_FOUND_PARTS_MIXED';

    /** U1: the parts of an application page: placed twice; not there, hidden or shown only sometimes though the page needs it. */
    public const APP_PART_DUPLICATE = 'APP_PART_DUPLICATE';

    public const APP_PART_MISSING = 'APP_PART_MISSING';

    public const APP_PART_HIDDEN = 'APP_PART_HIDDEN';

    public const APP_PART_CONDITIONAL = 'APP_PART_CONDITIONAL';

    public const APP_NOT_ALLOWED = 'APP_NOT_ALLOWED';

    private const UUID = '/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/';

    private const INSTANT = '/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})$/';

    private const MAX_ERRORS = 50;

    /** B9: the section-level reference to a global section. */
    public const GLOBAL_SECTION = 'global_section';

    /** B9: the contexts whose documents may refer to global sections. */
    public const GLOBAL_SECTION_CONTEXTS = ['page', 'cms', 'zone', 'header', 'footer', 'template', 'product'];

    /** B9: the contexts whose documents have search & sharing settings (`seo`). */
    public const SEO_CONTEXTS = ['page', 'cms'];

    /** B9: `seo` text limits (characters). */
    public const SEO_TITLE_MAX = 70;

    public const SEO_DESCRIPTION_MAX = 160;

    /** PB5: the longest custom canonical address. */
    public const SEO_CANONICAL_MAX = 2048;

    /** @var list<array{path: string, node_id: ?string, message: string}> */
    private array $errors = [];

    /** @var array<string, true> */
    private array $ids = [];

    /** @var array<string, true> */
    private array $anchors = [];

    private int $nodes = 0;

    /** B6: the id of the document's sticky section, once one is found. */
    private ?string $sticky = null;

    /**
     * B4: the document context (ElementRegistry::CONTEXTS) — which element types are allowed.
     * B9: `$global` — the content of a global section (one section, no references, no seo).
     * U1: `$page` — the application page (AppPages) a design in context `app` is of.
     */
    private function __construct(private readonly string $context, private readonly bool $global = false, private readonly ?string $template = null, private readonly ?string $page = null) {}

    /**
     * @param  array<string, mixed>  $document
     * @param  string  $context  B4: `page` (home / landing), `cms`, `header`, `footer` or `zone`;
     *                           B14: `template:<key>` for a store page template (its own rules:
     *                           main part, fields), plain `template` for any template;
     *                           U1: `app:<page>` for an application page
     * @param  bool  $global  B9: the content of a global section used in `$context`
     * @return array{schema_version: int, sections: list<array<string, mixed>>}
     *
     * @throws InvalidBuilderDocument
     */
    public static function normalize(array $document, string $context = 'page', bool $global = false): array
    {
        if ($context === 'app' || str_starts_with($context, AppPages::PREFIX)) {
            return (new self('app', page: AppPages::idOf($context)))->document($document);
        }
        [$base, $template] = self::splitContext($context);
        if (! in_array($base, ElementRegistry::CONTEXTS, true)) {
            throw new \InvalidArgumentException("Unknown builder document context \"{$context}\".");
        }

        return (new self($base, $global, $template))->document($document);
    }

    /**
     * B14: `[context, template key|null]` of a context (`template:shop` → `['template', 'shop']`;
     * an unknown template key stays the whole string, which is no context).
     *
     * @return array{0: string, 1: ?string}
     */
    public static function splitContext(string $context): array
    {
        if (str_starts_with($context, self::TEMPLATE_PREFIX)) {
            $key = substr($context, strlen(self::TEMPLATE_PREFIX));

            return in_array($key, ElementRegistry::TEMPLATES, true) ? ['template', $key] : [$context, null];
        }

        return [$context, null];
    }

    /**
     * B14: the context without the template key (`template:shop` → `template`).
     */
    public static function baseContext(string $context): string
    {
        return str_starts_with($context, AppPages::PREFIX) ? 'app' : self::splitContext($context)[0];
    }

    /**
     * B4: the context of a document key — `cms:<uuid>` → cms, `header`, `footer`, `zone:*` →
     * zone, everything else (home, landing pages) → page. B14: `template:<key>` → itself (a
     * store page template, validated with its own rules). U1: `app:<page>` → itself.
     */
    public static function contextOf(string $key): string
    {
        return match (true) {
            str_starts_with($key, 'cms:') => 'cms',
            $key === 'header', $key === 'footer' => $key,
            str_starts_with($key, 'zone:') => 'zone',
            // B22b.
            $key === self::PRODUCT_LAYOUT_PREFIX, str_starts_with($key, self::PRODUCT_LAYOUT_PREFIX.'@') => 'product',
            // B8b.
            str_starts_with($key, 'popup:') => 'popup',
            // B14.
            str_starts_with($key, self::TEMPLATE_PREFIX) && self::splitContext($key)[1] !== null => $key,
            // U1.
            str_starts_with($key, AppPages::PREFIX) => $key,
            default => 'page',
        };
    }

    /**
     * CB1: the element types a template cannot go live without: its main part — or, for a
     * checkout or an order page made of parts (ElementRegistry::TEMPLATE_PARTS), each of the required ones.
     *
     * @param  array<string, mixed>  $document
     * @return list<string>
     */
    public static function mainParts(array $document, string $template): array
    {
        if (self::parts($document, $template) !== []) {
            return ElementRegistry::TEMPLATE_REQUIRED_PARTS[$template];
        }

        return [ElementRegistry::TEMPLATE_CORE[$template]];
    }

    /**
     * CB1: the checkout parts of a document by type, in document order.
     *
     * @param  array<string, mixed>  $document
     * @return array<string, list<array{id: string, path: string, hidden: bool, node: array<string, mixed>}>>
     */
    public static function checkoutParts(array $document): array
    {
        return self::parts($document, 'checkout');
    }

    /**
     * CB1, OP1: the parts a template can be made of (ElementRegistry::TEMPLATE_PARTS) that a
     * document holds, by type, in document order.
     *
     * @param  array<string, mixed>  $document
     * @return array<string, list<array{id: string, path: string, hidden: bool, node: array<string, mixed>}>>
     */
    private static function parts(array $document, string $template): array
    {
        $parts = [];
        foreach (self::elements($document, ElementRegistry::TEMPLATE_PARTS[$template] ?? []) as $found) {
            $parts[$found['node']['type']][] = $found;
        }

        return $parts;
    }

    /**
     * B14: the element ids of a template's main part in a (normalized) document, in document
     * order (sections, columns, inner rows; global sections are not looked into).
     *
     * `hidden`: the element or a section / column / inner row around it is hidden (eye icon).
     *
     * @param  array<string, mixed>  $document
     * @param  string|null  $part  CB1: another element type than the template's main part (mainParts)
     * @return list<array{id: string, path: string, hidden: bool}>
     */
    public static function coreElements(array $document, string $template, ?string $part = null): array
    {
        return array_map(
            fn (array $found) => ['id' => $found['id'], 'path' => $found['path'], 'hidden' => $found['hidden']],
            self::elements($document, [$part ?? ElementRegistry::TEMPLATE_CORE[$template] ?? '']),
        );
    }

    /**
     * The elements of some types in document order; `hidden`: they or something around them is.
     *
     * @param  array<string, mixed>  $document
     * @param  list<string>  $types
     * @return list<array{id: string, path: string, hidden: bool, node: array<string, mixed>}>
     */
    private static function elements(array $document, array $types): array
    {
        $found = [];
        $hiddenPaths = [];
        self::walk($document, function (array $node, string $path, string $kind) use ($types, &$found, &$hiddenPaths) {
            $hidden = ($node['hidden'] ?? false) === true;
            foreach ($hiddenPaths as $hiddenPath) {
                $hidden = $hidden || str_starts_with($path, $hiddenPath.'.');
            }
            if ($hidden) {
                $hiddenPaths[] = $path;
            }
            if ($kind === 'element' && in_array($node['type'] ?? null, $types, true) && is_string($node['id'] ?? null)) {
                $found[] = ['id' => $node['id'], 'path' => $path, 'hidden' => $hidden, 'node' => $node];
            }
        });

        return $found;
    }

    /**
     * B23c: what the cart and checkout templates (ElementRegistry::SAFE_TEMPLATES) may not hold —
     * custom HTML, embeds and forms (SAFE_TEMPLATE_BLOCKED), a section / inner row background
     * video, global sections (edited elsewhere, they could gain any of those later) and A/B tests
     * (their arms and attribution would reach the checkout). Empty for every other document. Used
     * on save (normalize), restore, publish and in the page check.
     *
     * @param  array<string, mixed>  $document
     * @return list<array{path: string, node_id: ?string, message: string, code: string}>
     */
    public static function safePageErrors(array $document, ?string $template): array
    {
        if (! in_array($template, ElementRegistry::SAFE_TEMPLATES, true)) {
            return [];
        }
        $page = $template === 'cart' ? 'the cart page' : 'the checkout page';
        $errors = [];
        if (is_array($document['experiments'] ?? null) && $document['experiments'] !== []) {
            $errors[] = ['path' => 'experiments', 'node_id' => null, 'message' => "A/B tests cannot run on {$page}.", 'code' => self::SAFE_EXPERIMENT];
        }
        self::walk($document, function (array $node, string $path, string $kind) use (&$errors, $page) {
            $id = is_string($node['id'] ?? null) ? $node['id'] : null;
            if ($kind === self::GLOBAL_SECTION) {
                $errors[] = ['path' => $path, 'node_id' => $id, 'message' => "Global sections cannot be used on {$page}. Add the section's content to this page instead.", 'code' => self::SAFE_GLOBAL];

                return;
            }
            $type = $node['type'] ?? null;
            if ($kind === 'element' && in_array($type, ElementRegistry::SAFE_TEMPLATE_BLOCKED, true)) {
                $errors[] = ['path' => "{$path}.type", 'node_id' => $id, 'message' => 'The '.ElementRegistry::label((string) $type)." element cannot be used on {$page} (no code, embeds or forms there).", 'code' => self::SAFE_ELEMENT];
            }
            if (is_array($node['style'] ?? null) && ($node['style']['base']['background']['video'] ?? null) !== null) {
                $errors[] = ['path' => "{$path}.style.base.background.video", 'node_id' => $id, 'message' => "A background video cannot be used on {$page}.", 'code' => self::SAFE_EMBED];
            }
        });

        return $errors;
    }

    /**
     * U1: why a design of an application page cannot go live: a part the page needs is not there,
     * hidden, or shows only at some times or on some devices. Used on publish and in the page check.
     *
     * @param  array<string, mixed>  $document
     * @return list<array{code: string, node_id: ?string, path: string, message: string, part: string}>
     */
    public static function appPartErrors(array $document, string $page): array
    {
        $placed = [];
        foreach (self::elements($document, ElementRegistry::APP) as $found) {
            $placed[$found['node']['props']['part'] ?? ''] ??= $found;
        }
        $conditional = self::conditionalElements($document);
        $errors = [];
        foreach (AppPages::requiredParts($page, array_map(strval(...), array_keys($placed))) as $part => $label) {
            $found = $placed[$part] ?? null;
            [$code, $message] = match (true) {
                $found === null => [self::APP_PART_MISSING, "This page needs its part \"{$label}\". Add it before publishing."],
                $found['hidden'] => [self::APP_PART_HIDDEN, "The part \"{$label}\" is hidden, but this page needs it. Show it (and what is around it) before publishing."],
                isset($conditional[$found['id']]) => [self::APP_PART_CONDITIONAL, "The part \"{$label}\" must always show, on every device. Remove its schedule or device switches (and those of what is around it) before publishing."],
                default => [null, ''],
            };
            if ($code !== null) {
                $errors[] = ['code' => $code, 'node_id' => $found['id'] ?? null, 'path' => $found['path'] ?? 'sections', 'message' => $message, 'part' => $part];
            }
        }

        return $errors;
    }

    /**
     * B23c: whether the template's (first) main part shows only at some times, to some visitors
     * or on some devices (conditionalElements).
     *
     * @param  array<string, mixed>  $document
     * @param  string|null  $part  CB1: another element type than the template's main part (mainParts)
     */
    public static function coreConditional(array $document, string $template, ?string $part = null): bool
    {
        $first = self::coreElements($document, $template, $part)[0]['id'] ?? null;

        return $first !== null && isset(self::conditionalElements($document)[$first]);
    }

    /**
     * CB1: the elements shoppers must be able to fill in although a design can do without them —
     * the settings' own fields and the design's required inputs — that show only at some times,
     * to some visitors or on some devices: the others could not place an order.
     *
     * @param  array<string, mixed>  $document
     * @return list<array{id: string, path: string, type: string}>
     */
    public static function conditionalCheckoutInputs(array $document): array
    {
        $conditional = self::conditionalElements($document);
        $found = [];
        foreach (self::checkoutParts($document) as $type => $parts) {
            foreach ($parts as $part) {
                $needed = $type === 'checkout_extra' || ($type === 'checkout_field' && ($part['node']['props']['required'] ?? false) === true);
                if ($needed && ! $part['hidden'] && isset($conditional[$part['id']])) {
                    $found[] = ['id' => $part['id'], 'path' => $part['path'], 'type' => $type];
                }
            }
        }

        return $found;
    }

    /**
     * B23c: the ids of the elements that show only at some times, to some visitors or on some
     * devices — a schedule, an audience or a device switched off on the element or on a section /
     * column / inner row around it.
     *
     * @param  array<string, mixed>  $document
     * @return array<string, true>
     */
    private static function conditionalElements(array $document): array
    {
        $conditionalPaths = [];
        $ids = [];
        self::walk($document, function (array $node, string $path, string $kind) use (&$conditionalPaths, &$ids) {
            $visibility = is_array($node['visibility'] ?? null) ? $node['visibility'] : [];
            $conditional = ($node['schedule'] ?? null) !== null || ($node['audience'] ?? null) !== null || in_array(false, $visibility, true);
            foreach ($conditionalPaths as $conditionalPath) {
                $conditional = $conditional || str_starts_with($path, $conditionalPath.'.');
            }
            if ($conditional) {
                $conditionalPaths[] = $path;
                if ($kind === 'element' && is_string($node['id'] ?? null)) {
                    $ids[$node['id']] = true;
                }
            }
        });

        return $ids;
    }

    /**
     * A document without content.
     *
     * @return array{schema_version: int, sections: list<array<string, mixed>>}
     */
    public static function blank(): array
    {
        return ['schema_version' => self::SCHEMA_VERSION, 'sections' => []];
    }

    /**
     * B8b: a popup without content, with the default settings.
     *
     * @return array{schema_version: int, popup: array<string, mixed>, sections: list<array<string, mixed>>}
     */
    public static function blankPopup(): array
    {
        return ['schema_version' => self::SCHEMA_VERSION, 'popup' => PopupSettings::defaults(), 'sections' => []];
    }

    /**
     * B9: a global section's blank content — one empty boxed section with one full-width column.
     *
     * @return array{schema_version: int, sections: list<array<string, mixed>>}
     */
    public static function blankGlobal(string $sectionId, string $columnId): array
    {
        return ['schema_version' => self::SCHEMA_VERSION, 'sections' => [[
            'id' => $sectionId,
            'type' => 'section',
            'props' => ['layout' => 'boxed', 'anchor' => null],
            'columns' => [['id' => $columnId, 'type' => 'column', 'width' => ['base' => 100], 'style' => [], 'elements' => []]],
        ]]];
    }

    /**
     * B9: the global section ids a (normalized) document refers to.
     *
     * @param  array<string, mixed>  $document
     * @return list<string>
     */
    public static function globalRefs(array $document): array
    {
        $refs = [];
        foreach ($document['sections'] ?? [] as $section) {
            if (is_array($section) && ($section['type'] ?? null) === self::GLOBAL_SECTION && is_string($section['ref'] ?? null) && $section['ref'] !== '') {
                $refs[] = $section['ref'];
            }
        }

        return array_values(array_unique($refs));
    }

    /**
     * Calls `$visit(node, path, kind)` for every node of a (normalized) document, parents
     * before children; kind is `section`, `column` or `element` (B9: `global_section` for a
     * reference to a global section, which has no children here).
     *
     * @param  array<string, mixed>  $document
     * @param  callable(array<string, mixed>, string, string): void  $visit
     */
    public static function walk(array $document, callable $visit): void
    {
        foreach ($document['sections'] ?? [] as $s => $section) {
            if (($section['type'] ?? null) === self::GLOBAL_SECTION) {
                $visit($section, "sections.{$s}", self::GLOBAL_SECTION);

                continue;
            }
            $visit($section, "sections.{$s}", 'section');
            self::walkColumns($section['columns'] ?? [], "sections.{$s}.columns", $visit);
        }
    }

    /**
     * @param  list<array<string, mixed>>  $columns
     */
    private static function walkColumns(array $columns, string $path, callable $visit): void
    {
        foreach ($columns as $c => $column) {
            $visit($column, "{$path}.{$c}", 'column');
            foreach ($column['elements'] ?? [] as $e => $element) {
                $visit($element, "{$path}.{$c}.elements.{$e}", 'element');
                if (isset($element['columns'])) {
                    self::walkColumns($element['columns'], "{$path}.{$c}.elements.{$e}.columns", $visit);
                }
            }
        }
    }

    /**
     * @param  array<string, mixed>  $document
     * @return array{schema_version: int, sections: list<array<string, mixed>>}
     */
    private function document(array $document): array
    {
        $size = strlen((string) json_encode($document, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
        if ($size > self::MAX_BYTES) {
            throw new InvalidBuilderDocument([$this->entry('', null, 'The page is too large ('.$size.' bytes; at most '.self::MAX_BYTES.').')]);
        }

        $version = $document['schema_version'] ?? self::SCHEMA_VERSION;
        if ($version !== self::SCHEMA_VERSION) {
            $this->error('schema_version', null, 'Unsupported schema version; expected '.self::SCHEMA_VERSION.'.');
        }

        $sections = [];
        $raw = $document['sections'] ?? null;
        if (! is_array($raw) || ! array_is_list($raw)) {
            $this->error('sections', null, 'The sections must be a list.');
        } elseif (count($raw) > self::MAX_SECTIONS) {
            $this->error('sections', null, 'A page can have at most '.self::MAX_SECTIONS.' sections.');
        } else {
            foreach ($raw as $i => $section) {
                $normalized = is_array($section) && ($section['type'] ?? null) === self::GLOBAL_SECTION
                    ? $this->globalSection($section, "sections.{$i}")
                    : $this->section($section, "sections.{$i}");
                if ($normalized !== null) {
                    $sections[] = $normalized;
                }
            }
            if ($this->global && count($raw) !== 1) {
                $this->error('sections', null, 'A global section holds exactly one section.');
            }
        }
        // B9: search & sharing (pages and content pages; kept only when set).
        $seo = array_key_exists('seo', $document) && $document['seo'] !== null ? $this->seo($document['seo']) : null;

        if ($this->nodes > self::MAX_NODES) {
            $this->error('sections', null, 'A page can have at most '.self::MAX_NODES.' sections, columns and elements in all ('.$this->nodes.' given).');
        }
        // B8b: a popup's settings (other documents have none; the key is dropped).
        $popup = $this->context === 'popup'
            ? PopupSettings::normalize($document['popup'] ?? null, fn (string $path, string $message, ?string $code = null) => $this->error($path === '' ? 'popup' : "popup.{$path}", null, $message, $code))
            : null;
        // B12: the order on tablets and phones (kept only when set).
        $deviceOrder = DeviceOrder::normalize(
            $document['device_order'] ?? null,
            ['sections' => $sections],
            fn (string $path, ?string $nodeId, string $message, string $code) => $this->error($path, $nodeId, $message, $code),
        );
        // B13: A/B tests (pages, content pages and shop areas; kept only when there are any).
        $experiments = $this->experiments($document['experiments'] ?? null, $sections);
        // B18: the motion theme last applied (any document; kept only when set).
        $motionTheme = $document['motion_theme'] ?? null;
        if ($motionTheme !== null && ! in_array($motionTheme, self::MOTION_THEMES, true)) {
            $this->error('motion_theme', null, 'Choose one of: '.implode(', ', self::MOTION_THEMES).'.');
            $motionTheme = null;
        }
        // B19: the reading progress bar (pages, content pages, templates; kept only when set).
        $scrollProgress = $this->scrollProgress($document['scroll_progress'] ?? null);
        // B14: a store page template holds its main part at most once (exactly once to publish).
        if ($this->template !== null) {
            foreach (array_slice(self::coreElements(['sections' => $sections], $this->template), 1) as $extra) {
                $this->error($extra['path'], $extra['id'], 'This store page can hold its main part only once.', self::CORE_DUPLICATE);
            }
            $this->checkParts(['sections' => $sections], $this->template);
            // B23c: the cart and checkout hold no code, embeds, forms, globals or A/B tests.
            foreach (self::safePageErrors(['sections' => $sections, 'experiments' => $experiments], $this->template) as $unsafe) {
                $this->error($unsafe['path'], $unsafe['node_id'], $unsafe['message'], $unsafe['code']);
            }
        }
        // U1: each part of an application page once; U4: none beside the page as a whole, which has them all.
        $parts = $this->context === 'app' ? self::elements(['sections' => $sections], ElementRegistry::APP) : [];
        $whole = $parts === [] || $this->page === null ? null : AppPages::wholePart($this->page);
        $hasWhole = in_array($whole, array_map(fn (array $found) => $found['node']['props']['part'], $parts), true);
        $placed = [];
        foreach ($parts as $found) {
            $part = $found['node']['props']['part'];
            if ($part !== '' && isset($placed[$part])) {
                $this->error($found['path'], $found['id'], 'This part is already on the page. Move it instead of adding it again.', self::APP_PART_DUPLICATE);
            } elseif ($part !== '' && $hasWhole && $part !== $whole) {
                $this->error($found['path'], $found['id'], 'This part is already in the page as a whole. Take the page apart to have it by itself.', self::APP_PART_DUPLICATE);
            }
            $placed[$part] = true;
        }
        // B22b: the product page layout — one buy block (the quick-buy bar and focus rely on it)
        // and whether the quick-buy bar shows (kept only when set; absent = on).
        $quickBuyBar = $document['quick_buy_bar'] ?? null;
        if ($quickBuyBar !== null && ($this->context !== 'product' || $this->global || ! is_bool($quickBuyBar))) {
            $this->error('quick_buy_bar', null, $this->context === 'product' && ! $this->global ? 'The quick-buy bar setting is true or false.' : 'Only the product page layout has a quick-buy bar setting.');
            $quickBuyBar = null;
        }
        if ($this->context === 'product') {
            $buys = 0;
            self::walk(['sections' => $sections], function (array $node, string $path, string $kind) use (&$buys) {
                if ($kind === 'element' && $node['type'] === 'product_buy' && ++$buys > 1) {
                    $this->error($path, $node['id'], 'The product page can hold the buy block only once.', self::PRODUCT_BUY_DUPLICATE);
                }
            });
        }
        if ($this->errors !== []) {
            throw new InvalidBuilderDocument($this->errors);
        }

        $result = ['schema_version' => self::SCHEMA_VERSION];
        if ($popup !== null) {
            $result['popup'] = $popup;
        } elseif ($seo !== null) {
            $result['seo'] = $seo;
        }
        $result['sections'] = $sections;
        if ($deviceOrder !== null) {
            $result['device_order'] = $deviceOrder;
        }
        if ($experiments !== []) {
            $result['experiments'] = $experiments;
        }
        if ($motionTheme !== null) {
            $result['motion_theme'] = $motionTheme;
        }
        if ($scrollProgress !== null) {
            $result['scroll_progress'] = $scrollProgress;
        }
        if ($quickBuyBar !== null) {
            $result['quick_buy_bar'] = $quickBuyBar;
        }

        return $result;
    }

    /**
     * B19: the page reading progress bar `{position, color_role, thickness}` (missing keys take
     * the defaults) — null when off; pages, content pages and store page templates only.
     *
     * @return array{position: string, color_role: string, thickness: int}|null
     */
    private function scrollProgress(mixed $value): ?array
    {
        if ($value === null) {
            return null;
        }
        if ($this->global || ! in_array($this->context, self::SCROLL_PROGRESS_CONTEXTS, true)) {
            $this->error('scroll_progress', null, 'Only pages, content pages and store page templates can show a reading progress bar.');

            return null;
        }
        if (! is_array($value) || ($value !== [] && array_is_list($value))) {
            $this->error('scroll_progress', null, 'The reading progress bar is null or {position, color_role, thickness}.');

            return null;
        }
        $result = self::SCROLL_PROGRESS_DEFAULTS;
        $valid = true;
        foreach (['position' => self::SCROLL_PROGRESS_POSITIONS, 'color_role' => self::SCROLL_PROGRESS_COLOR_ROLES] as $key => $allowed) {
            if (! array_key_exists($key, $value)) {
                continue;
            }
            if (! in_array($value[$key], $allowed, true)) {
                $this->error("scroll_progress.{$key}", null, 'Choose one of: '.implode(', ', $allowed).'.');
                $valid = false;

                continue;
            }
            $result[$key] = $value[$key];
        }
        if (array_key_exists('thickness', $value)) {
            [$min, $max] = self::SCROLL_PROGRESS_THICKNESS;
            if (! is_int($value['thickness']) || $value['thickness'] < $min || $value['thickness'] > $max) {
                $this->error('scroll_progress.thickness', null, "Enter a whole number from {$min} to {$max}.");
                $valid = false;
            } else {
                $result['thickness'] = $value['thickness'];
            }
        }

        return $valid ? $result : null;
    }

    /**
     * B13: the document's A/B tests (Experiments), checked against its sections.
     *
     * @param  list<array<string, mixed>>  $sections  normalized
     * @return list<array<string, mixed>>
     */
    private function experiments(mixed $value, array $sections): array
    {
        $error = fn (string $path, ?string $nodeId, string $message) => $this->error($path, $nodeId, $message, Experiments::ERROR_CODE);
        if ($value !== null && $value !== [] && ($this->global || ! in_array($this->context, Experiments::CONTEXTS, true))) {
            $error('experiments', null, 'Only pages, content pages and shop areas can have A/B tests.');

            return [];
        }
        $experiments = Experiments::normalize($value, $error);
        Experiments::check($experiments, $sections, $error);

        return $experiments;
    }

    /**
     * B9: a reference to a global section `{id, type, ref, hidden, schedule}` (sections[] only).
     *
     * @param  array<string, mixed>  $node
     * @return array<string, mixed>|null
     */
    private function globalSection(array $node, string $path): ?array
    {
        $this->nodes++;
        $id = $this->id($node, $path);
        if ($this->global || ! in_array($this->context, self::GLOBAL_SECTION_CONTEXTS, true)) {
            $this->error("{$path}.type", $id, $this->global ? 'A global section cannot contain another global section.' : 'Global sections cannot be used here.', 'GLOBAL_NOT_ALLOWED');

            return null;
        }
        $ref = $node['ref'] ?? null;
        if (! is_string($ref) || preg_match(self::UUID, strtolower($ref)) !== 1) {
            $this->error("{$path}.ref", $id, 'Choose a global section.');
            $ref = '';
        }
        $hidden = $node['hidden'] ?? false;
        if (! is_bool($hidden)) {
            $this->error("{$path}.hidden", $id, 'Hidden is true or false.');
            $hidden = false;
        }

        return [
            'id' => $id,
            'type' => self::GLOBAL_SECTION,
            'ref' => strtolower($ref),
            'hidden' => $hidden,
            'schedule' => $this->schedule($node['schedule'] ?? null, "{$path}.schedule", $id),
            // B13: who sees the global section here.
            ...$this->audience($node, $path, $id),
        ];
    }

    /**
     * B9: search & sharing settings `{title, description, image: {media_id}|null, noindex,
     * translations: {bn?: {title?, description?}}}` — pages and content pages only. Blank texts
     * are null (other texts kept as sent); the image's owner is checked by BuilderReferences.
     *
     * PB5: `nofollow` (true: search engines don't follow the page's links) and `canonical` (the
     * preferred address of the page: an http(s) URL or a path on the store, `/…`), each kept only
     * when set, so pages saved before keep their exact shape.
     *
     * @return array<string, mixed>|null
     */
    private function seo(mixed $value): ?array
    {
        if ($this->global || ! in_array($this->context, self::SEO_CONTEXTS, true)) {
            $this->error('seo', null, 'Only pages and content pages have search and sharing settings.');

            return null;
        }
        if (! is_array($value) || ($value !== [] && array_is_list($value))) {
            $this->error('seo', null, 'The search and sharing settings must be an object.');

            return null;
        }
        $limits = ['title' => self::SEO_TITLE_MAX, 'description' => self::SEO_DESCRIPTION_MAX];
        $text = function (mixed $text, string $path, int $max): ?string {
            if ($text === null || (is_string($text) && trim($text) === '')) {
                return null;
            }
            if (! is_string($text) || mb_strlen($text) > $max) {
                $this->error($path, null, "At most {$max} characters.");

                return null;
            }

            return $text;
        };

        $result = [];
        foreach ($limits as $field => $max) {
            $result[$field] = $text($value[$field] ?? null, "seo.{$field}", $max);
        }
        $image = $value['image'] ?? null;
        if ($image !== null) {
            $mediaId = is_array($image) ? ($image['media_id'] ?? null) : null;
            if (! is_string($mediaId) || preg_match(self::UUID, strtolower($mediaId)) !== 1) {
                $this->error('seo.image', null, 'Choose an image from the media library.');
                $image = null;
            } else {
                $image = ['media_id' => strtolower($mediaId)];
            }
        }
        $result['image'] = $image;
        $noindex = $value['noindex'] ?? false;
        if (! is_bool($noindex)) {
            $this->error('seo.noindex', null, 'Hide from search engines is true or false.');
            $noindex = false;
        }
        $result['noindex'] = $noindex;
        $nofollow = $value['nofollow'] ?? false;
        if (! is_bool($nofollow)) {
            $this->error('seo.nofollow', null, 'Don\'t follow links is true or false.');
        } elseif ($nofollow) {
            $result['nofollow'] = true;
        }
        $canonical = $value['canonical'] ?? null;
        if (is_string($canonical) && trim($canonical) !== '') {
            $canonical = trim($canonical);
            if (self::canonicalAddress($canonical)) {
                $result['canonical'] = $canonical;
            } else {
                $this->error('seo.canonical', null, 'Enter a full web address (https://…) or a path on your shop (/p/…), at most '.self::SEO_CANONICAL_MAX.' characters.');
            }
        } elseif ($canonical !== null && ! is_string($canonical)) {
            $this->error('seo.canonical', null, 'The preferred address must be text.');
        }

        $translations = [];
        $raw = $value['translations'] ?? null;
        if ($raw !== null && ! is_array($raw)) {
            $this->error('seo.translations', null, 'The translations must be an object.');
            $raw = null;
        }
        foreach (LocaleContext::TRANSLATABLE as $locale) {
            if (! is_array($raw[$locale] ?? null)) {
                continue;
            }
            $texts = [];
            foreach ($limits as $field => $max) {
                $translated = $text($raw[$locale][$field] ?? null, "seo.translations.{$locale}.{$field}", $max);
                if ($translated !== null) {
                    $texts[$field] = $translated;
                }
            }
            if ($texts !== []) {
                $translations[$locale] = $texts;
            }
        }
        $result['translations'] = $translations;

        return $result;
    }

    /** PB5: an http(s) URL with a host, or a path on the store (`/…`, not `//…`); no spaces or control characters. */
    public static function canonicalAddress(string $value): bool
    {
        if (mb_strlen($value) > self::SEO_CANONICAL_MAX || preg_match('/[\s\x00-\x1F\x7F]/u', $value) === 1) {
            return false;
        }
        if (str_starts_with($value, '/')) {
            return ! str_starts_with($value, '//') && ! str_starts_with($value, '/\\');
        }
        $scheme = strtolower((string) parse_url($value, PHP_URL_SCHEME));

        return in_array($scheme, ['http', 'https'], true) && filter_var($value, FILTER_VALIDATE_URL) !== false && is_string(parse_url($value, PHP_URL_HOST));
    }

    /**
     * @return array<string, mixed>|null
     */
    private function section(mixed $node, string $path): ?array
    {
        if (! is_array($node)) {
            $this->error($path, null, 'A section must be an object.');

            return null;
        }
        $this->nodes++;
        $id = $this->id($node, $path);
        if (($node['type'] ?? 'section') !== 'section') {
            $this->error("{$path}.type", $id, 'The type of a section must be "section".');
        }

        $props = is_array($node['props'] ?? null) ? $node['props'] : [];
        $layout = $props['layout'] ?? 'boxed';
        if (! in_array($layout, self::SECTION_LAYOUTS, true)) {
            $this->error("{$path}.props.layout", $id, 'The layout must be one of: '.implode(', ', self::SECTION_LAYOUTS).'.');
            $layout = 'boxed';
        }
        $anchor = $props['anchor'] ?? null;
        if ($anchor !== null) {
            if (! is_string($anchor) || preg_match('/'.self::ANCHOR_PATTERN.'/', $anchor) !== 1) {
                $this->error("{$path}.props.anchor", $id, 'The anchor must be lower-case letters, digits and dashes, starting with a letter (at most 60).');
                $anchor = null;
            } elseif (isset($this->anchors[$anchor])) {
                $this->error("{$path}.props.anchor", $id, "The anchor \"{$anchor}\" is used by another section.");
            } else {
                $this->anchors[$anchor] = true;
            }
        }

        $sectionProps = ['layout' => $layout, 'anchor' => $anchor];
        // B6: `sticky` and the shape dividers are kept only when set (a section without them
        // normalizes exactly as before B6).
        $sticky = $props['sticky'] ?? false;
        if (! is_bool($sticky)) {
            $this->error("{$path}.props.sticky", $id, 'Sticky is true or false.');
        } elseif ($sticky) {
            if ($this->global) {
                // B9: a page could otherwise end up with two sticky sections.
                $this->error("{$path}.props.sticky", $id, 'A global section cannot stick to the top.');
            } elseif (! in_array($this->context, self::STICKY_CONTEXTS, true)) {
                $this->error("{$path}.props.sticky", $id, 'Only sections of pages, content pages and shop areas can stick to the top.');
            } elseif ($this->sticky !== null) {
                $this->error("{$path}.props.sticky", $id, 'Only one section of a page can stick to the top.');
            } else {
                $this->sticky = $id ?? '';
            }
            $sectionProps['sticky'] = true;
        }
        foreach (['shape_top', 'shape_bottom'] as $key) {
            $shape = $this->shape($props[$key] ?? null, "{$path}.props.{$key}", $id);
            if ($shape !== null) {
                $sectionProps[$key] = $shape;
            }
        }

        // B9: sections may have a parallax background.
        $common = $this->common($node, $path, $id, [], true, true);
        // B19: the background image moving with the scroll — only with a background image, and
        // it replaces the parallax.
        $backgroundScroll = $props['background_scroll'] ?? null;
        if ($backgroundScroll !== null && $backgroundScroll !== 'none') {
            $background = $common['style']['base']['background'] ?? null;
            if (! in_array($backgroundScroll, self::BACKGROUND_SCROLLS, true)) {
                $this->error("{$path}.props.background_scroll", $id, 'Choose one of: '.implode(', ', self::BACKGROUND_SCROLLS).'.');
            } elseif (($background['type'] ?? null) === 'image' && isset($background['image']['media_id'])) {
                $sectionProps['background_scroll'] = $backgroundScroll;
                unset($common['style']['base']['background']['parallax']);
            }
        }

        return [
            'id' => $id,
            'type' => 'section',
            'props' => $sectionProps,
            ...$common,
            'columns' => $this->columns($node['columns'] ?? null, "{$path}.columns", $id, false),
            ...$this->experimentArm($node['experiment'] ?? null, "{$path}.experiment", $id),
        ];
    }

    /**
     * B13: the A/B test version a top-level section is (`['experiment' => {id, arm}]` when set);
     * whether the test exists is checked with the document's tests (Experiments::check()).
     *
     * @return array{experiment?: array{id: string, arm: string}}
     */
    private function experimentArm(mixed $value, string $path, ?string $id): array
    {
        if ($value === null) {
            return [];
        }
        if ($this->global || ! in_array($this->context, Experiments::CONTEXTS, true)) {
            $this->error($path, $id, 'Only sections of pages, content pages and shop areas can be part of an A/B test.', Experiments::ERROR_CODE);

            return [];
        }
        $arm = Experiments::arm($value, $path, $id, fn (string $at, ?string $node, string $message) => $this->error($at, $node, $message, Experiments::ERROR_CODE));

        return $arm === null ? [] : ['experiment' => $arm];
    }

    /**
     * B6: a section shape divider `{shape, color, height, flip}`, or null for none.
     * B18: `animate` (flow | drift | pulse) kept only when not `none`.
     *
     * @return array{shape: string, color: string, height: int, flip: bool, animate?: string}|null
     */
    private function shape(mixed $value, string $path, ?string $id): ?array
    {
        if ($value === null) {
            return null;
        }
        if (! is_array($value)) {
            $this->error($path, $id, 'A shape divider is null or {shape, color, height, flip}.');

            return null;
        }
        $valid = true;
        $shape = $value['shape'] ?? null;
        if (! in_array($shape, self::SHAPES, true)) {
            $this->error("{$path}.shape", $id, 'Choose one of: '.implode(', ', self::SHAPES).'.');
            $valid = false;
        }
        $color = StyleSchema::color($value['color'] ?? null);
        if ($color === null) {
            $this->error("{$path}.color", $id, 'Use #rrggbb, #rrggbbaa or a theme colour (theme:<role>).');
            $valid = false;
        }
        $height = $value['height'] ?? 64;
        if (! is_int($height) || $height < self::SHAPE_HEIGHT[0] || $height > self::SHAPE_HEIGHT[1]) {
            $this->error("{$path}.height", $id, 'Enter a whole number from '.self::SHAPE_HEIGHT[0].' to '.self::SHAPE_HEIGHT[1].'.');
            $valid = false;
        }
        $flip = $value['flip'] ?? false;
        if (! is_bool($flip)) {
            $this->error("{$path}.flip", $id, 'Flip is true or false.');
            $valid = false;
        }
        $animate = $value['animate'] ?? null;
        if ($animate !== null && ! in_array($animate, self::SHAPE_ANIMATIONS, true)) {
            $this->error("{$path}.animate", $id, 'Choose one of: '.implode(', ', self::SHAPE_ANIMATIONS).'.');
            $valid = false;
        }
        if (! $valid) {
            return null;
        }
        $result = ['shape' => $shape, 'color' => $color, 'height' => $height, 'flip' => $flip];
        if ($animate !== null && $animate !== 'none') {
            $result['animate'] = $animate;
        }

        return $result;
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function columns(mixed $columns, string $path, ?string $parentId, bool $inner): array
    {
        if (! is_array($columns) || ! array_is_list($columns) || count($columns) < 1 || count($columns) > self::MAX_COLUMNS) {
            $this->error($path, $parentId, 'A row needs 1 to '.self::MAX_COLUMNS.' columns.');

            return [];
        }

        $result = [];
        foreach ($columns as $i => $column) {
            $normalized = $this->column($column, "{$path}.{$i}", $inner);
            if ($normalized !== null) {
                $result[] = $normalized;
            }
        }

        return $result;
    }

    /**
     * @return array<string, mixed>|null
     */
    private function column(mixed $node, string $path, bool $inner): ?array
    {
        if (! is_array($node)) {
            $this->error($path, null, 'A column must be an object.');

            return null;
        }
        $this->nodes++;
        $id = $this->id($node, $path);
        if (($node['type'] ?? 'column') !== 'column') {
            $this->error("{$path}.type", $id, 'The type of a column must be "column".');
        }

        $width = [];
        $raw = is_array($node['width'] ?? null) ? $node['width'] : [];
        foreach (StyleSchema::BREAKPOINTS as $breakpoint) {
            if (! array_key_exists($breakpoint, $raw) || ($breakpoint !== 'base' && $raw[$breakpoint] === null)) {
                if ($breakpoint === 'base') {
                    $this->error("{$path}.width.base", $id, 'A column needs a width.');
                }

                continue;
            }
            $value = $raw[$breakpoint];
            $rounded = is_int($value) || is_float($value) ? round((float) $value, 2) : null;
            if ($rounded === null || $rounded < self::COLUMN_WIDTH[0] || $rounded > self::COLUMN_WIDTH[1]) {
                $this->error("{$path}.width.{$breakpoint}", $id, 'A column width is a percentage from '.self::COLUMN_WIDTH[0].' to '.self::COLUMN_WIDTH[1].'.');

                continue;
            }
            $width[$breakpoint] = $rounded === floor($rounded) ? (int) $rounded : $rounded;
        }

        $elements = [];
        $raw = $node['elements'] ?? [];
        if (! is_array($raw) || ! array_is_list($raw)) {
            $this->error("{$path}.elements", $id, 'The elements must be a list.');
        } elseif (count($raw) > self::MAX_ELEMENTS_PER_COLUMN) {
            $this->error("{$path}.elements", $id, 'A column can hold at most '.self::MAX_ELEMENTS_PER_COLUMN.' elements.');
        } else {
            foreach ($raw as $i => $element) {
                $normalized = $this->element($element, "{$path}.elements.{$i}", $inner);
                if ($normalized !== null) {
                    $elements[] = $normalized;
                }
            }
        }

        return [
            'id' => $id,
            'type' => 'column',
            'width' => $width,
            'style' => StyleSchema::normalize($node['style'] ?? null),
            'elements' => $elements,
            ...$this->marks($node, $path, $id),
        ];
    }

    /**
     * CB1: a checkout holds the whole form in one piece or its parts — each part once, the
     * store's own inputs up to CHECKOUT_FIELDS_MAX times. OP1: an order page the same with its summary.
     *
     * @param  array<string, mixed>  $document
     */
    private function checkParts(array $document, string $template): void
    {
        $parts = self::parts($document, $template);
        if ($parts === []) {
            return;
        }
        $checkout = $template === 'checkout';
        [$wholeName, $pageName, $mixed] = match ($template) {
            'checkout' => ['checkout form', 'The checkout', self::PARTS_MIXED],
            'cart' => ['cart', 'The cart page', self::CART_PARTS_MIXED],
            'shop', 'category', 'brand', 'search' => ['product listing', 'This page', self::LISTING_PARTS_MIXED],
            'blog_post' => ['blog post', 'The blog post page', self::POST_PARTS_MIXED],
            'not_found' => ['“page not found” message', 'This page', self::NOT_FOUND_PARTS_MIXED],
            default => ['order summary', 'The order page', self::ORDER_PARTS_MIXED],
        };
        foreach (self::coreElements($document, $template) as $whole) {
            $this->error($whole['path'], $whole['id'], "This page holds the whole {$wholeName} and parts of it as well. Keep one of them.", $mixed);
        }
        foreach ($parts as $type => $found) {
            $most = $type === 'checkout_field' ? ElementRegistry::CHECKOUT_FIELDS_MAX : 1;
            foreach (array_slice($found, $most) as $extra) {
                $most === 1
                    ? $this->error($extra['path'], $extra['id'], $pageName.' can hold '.ElementRegistry::label($type).' only once.', self::CORE_DUPLICATE)
                    : $this->error($extra['path'], $extra['id'], "The checkout can hold at most {$most} input fields of your own.");
            }
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    private function element(mixed $node, string $path, bool $inInnerRow): ?array
    {
        if (! is_array($node)) {
            $this->error($path, null, 'An element must be an object.');

            return null;
        }
        $this->nodes++;
        $id = $this->id($node, $path);
        $type = $node['type'] ?? null;
        if ($type === 'app_part') {
            // U1: ids that changed in the code since the design was saved.
            $node = AppElementProps::current($node, $this->page);
        }
        if (! ElementRegistry::exists($type)) {
            $this->error("{$path}.type", $id, 'Unknown element type.');

            return null;
        }
        if ($type === 'inner_row' && $inInnerRow) {
            $this->error("{$path}.type", $id, 'An inner row cannot contain another inner row.');

            return null;
        }
        // B14: a template's main part only in its own template (the product listing in the
        // listing templates).
        $otherTemplate = $this->template !== null && in_array($type, ElementRegistry::TEMPLATE_CORE, true)
            && ElementRegistry::TEMPLATE_CORE[$this->template] !== $type;
        // CB1, OP1: the checkout's parts only on the checkout, the order page's only there. LP1: the
        // listing pages share theirs, so a part is out of place only where the page's own list lacks it.
        foreach (ElementRegistry::TEMPLATE_PARTS as $parts) {
            $otherTemplate = $otherTemplate || ($this->template !== null && in_array($type, $parts, true)
                && ! in_array($type, ElementRegistry::TEMPLATE_PARTS[$this->template] ?? [], true));
        }
        if ($otherTemplate || ! in_array($this->context, ElementRegistry::allowedIn($type), true)) {
            $noun = ['page' => 'this page', 'cms' => 'a content page', 'header' => 'the header', 'footer' => 'the footer', 'zone' => 'a shop area', 'popup' => 'a popup', 'template' => 'this store page', 'product' => 'the product page layout', 'app' => 'an application page'][$this->context];
            $this->error("{$path}.type", $id, 'The '.ElementRegistry::label($type).' element cannot be used in '.$noun.'.', 'ELEMENT_NOT_ALLOWED');

            return null;
        }

        $props = $node['props'] ?? [];
        if (! is_array($props)) {
            $this->error("{$path}.props", $id, 'The props must be an object.');
            $props = [];
        }

        $raw = $props;
        $props = $this->props($type, $props, "{$path}.props", $id);
        // B18: a text effect (headings, texts, calls to action) and a card hover (product
        // listings) — kept only when set.
        if (isset(ElementRegistry::TEXT_EFFECT_ELEMENTS[$type])) {
            $effect = $this->textEffect($raw['text_effect'] ?? null, "{$path}.props.text_effect", $id);
            if ($effect !== null) {
                $props['text_effect'] = $effect;
            }
        }
        if (in_array($type, ElementRegistry::CARD_HOVER_ELEMENTS, true)) {
            $cardHover = $this->cardHover($type, $raw['card_hover'] ?? null, "{$path}.props.card_hover", $id);
            if ($cardHover !== null) {
                $props['card_hover'] = $cardHover;
            }
        }
        // B19: a slow zoom of the pictures (Ken Burns) — kept only when set.
        if (in_array($type, ElementRegistry::KEN_BURNS_ELEMENTS, true)) {
            $props += $this->kenBurns($raw, "{$path}.props", $id);
        }
        $result = [
            'id' => $id,
            'type' => $type,
            'props' => $props,
            // B6: list items' fields are translated with dot keys (`items.<item id>.title`); inner
            // rows may have a background video like sections.
            ...$this->common($node, $path, $id, ElementRegistry::translationFields($type, $props), $type === 'inner_row'),
        ];
        if (($props['text_effect']['type'] ?? null) === 'reveal_letters') {
            $this->checkRevealLetters($type, $props, $result['translations'], $path, $id);
        }
        if (ElementRegistry::children($type) === 'columns') {
            $result['columns'] = $this->columns($node['columns'] ?? null, "{$path}.columns", $id, true);
        }

        return $result;
    }

    /**
     * B18: a text effect `{type, words?, speed?, color_role?, cycles?}` — null (none) when unset
     * or `none`. `words` (1–6 texts of at most 40 characters) only for rotating words; `cycles`
     * (1–5, or null = until paused) only for the typewriter and rotating words, kept when sent.
     *
     * @return array<string, mixed>|null
     */
    private function textEffect(mixed $value, string $path, ?string $id): ?array
    {
        if ($value === null) {
            return null;
        }
        if (! is_array($value) || ($value !== [] && array_is_list($value))) {
            $this->error($path, $id, 'A text effect is null or {type, words?, speed?, color_role?, cycles?}.');

            return null;
        }
        $type = $value['type'] ?? null;
        if (! in_array($type, ElementRegistry::TEXT_EFFECT_TYPES, true)) {
            $this->error("{$path}.type", $id, 'Choose one of: '.implode(', ', ElementRegistry::TEXT_EFFECT_TYPES).'.');

            return null;
        }
        if ($type === 'none') {
            return null;
        }
        $valid = true;
        $result = ['type' => $type];
        if ($type === 'rotate_words') {
            $words = $value['words'] ?? null;
            [$min, $max] = ElementRegistry::TEXT_EFFECT_WORDS;
            $limit = ElementRegistry::TEXT_EFFECT_WORD_MAX;
            if (! is_array($words) || ! array_is_list($words) || count($words) < $min || count($words) > $max) {
                $this->error("{$path}.words", $id, "Add {$min} to {$max} words to rotate.");
                $valid = false;
            } else {
                foreach ($words as $i => $word) {
                    if (! is_string($word) || trim($word) === '' || mb_strlen($word) > $limit) {
                        $this->error("{$path}.words.{$i}", $id, "Enter 1 to {$limit} characters.");
                        $valid = false;
                    }
                }
                $result['words'] = $words;
            }
        }
        foreach (['speed' => ElementRegistry::TEXT_EFFECT_SPEEDS, 'color_role' => ElementRegistry::TEXT_EFFECT_COLOR_ROLES] as $key => $allowed) {
            $option = $value[$key] ?? null;
            if ($option === null) {
                continue;
            }
            if (! in_array($option, $allowed, true)) {
                $this->error("{$path}.{$key}", $id, 'Choose one of: '.implode(', ', $allowed).'.');
                $valid = false;

                continue;
            }
            $result[$key] = $option;
        }
        if (in_array($type, ElementRegistry::TEXT_EFFECT_CYCLING, true) && array_key_exists('cycles', $value)) {
            $cycles = $value['cycles'];
            [$min, $max] = ElementRegistry::TEXT_EFFECT_CYCLES;
            if ($cycles !== null && (! is_int($cycles) || $cycles < $min || $cycles > $max)) {
                $this->error("{$path}.cycles", $id, "Enter a whole number from {$min} to {$max}, or null to repeat until paused.");
                $valid = false;
            } else {
                $result['cycles'] = $cycles;
            }
        }

        return $valid ? $result : null;
    }

    /**
     * B19: `['ken_burns' => slow|normal, 'ken_burns_direction'? => alternate|in|out]`, or [] when
     * unset / `none` (the direction only with the zoom).
     *
     * @param  array<string, mixed>  $raw
     * @return array{ken_burns?: string, ken_burns_direction?: string}
     */
    private function kenBurns(array $raw, string $path, ?string $id): array
    {
        $value = $raw['ken_burns'] ?? null;
        if ($value === null || $value === 'none') {
            return [];
        }
        if (! in_array($value, ElementRegistry::KEN_BURNS, true)) {
            $this->error("{$path}.ken_burns", $id, 'Choose one of: '.implode(', ', ElementRegistry::KEN_BURNS).'.');

            return [];
        }
        $result = ['ken_burns' => $value];
        $direction = $raw['ken_burns_direction'] ?? null;
        if ($direction !== null) {
            if (! in_array($direction, ElementRegistry::KEN_BURNS_DIRECTIONS, true)) {
                $this->error("{$path}.ken_burns_direction", $id, 'Choose one of: '.implode(', ', ElementRegistry::KEN_BURNS_DIRECTIONS).'.');
            } else {
                $result['ken_burns_direction'] = $direction;
            }
        }

        return $result;
    }

    /**
     * B18: a letter-by-letter reveal only for short texts — the base text and its translations.
     *
     * @param  array<string, mixed>  $props  normalized
     * @param  array<string, array<string, string>>  $translations  normalized
     */
    private function checkRevealLetters(string $type, array $props, array $translations, string $path, ?string $id): void
    {
        $field = ElementRegistry::TEXT_EFFECT_ELEMENTS[$type];
        $max = ElementRegistry::TEXT_EFFECT_REVEAL_LETTERS_MAX;
        $message = "Letter by letter works for texts of at most {$max} characters. Shorten the text or choose another effect.";
        if (self::plainLength($props[$field] ?? null) > $max) {
            $this->error("{$path}.props.text_effect.type", $id, $message, ElementRegistry::TEXT_EFFECT_TOO_LONG);
        }
        foreach ($translations as $locale => $texts) {
            if (self::plainLength($texts[$field] ?? null) > $max) {
                $this->error("{$path}.translations.{$locale}.{$field}", $id, $message, ElementRegistry::TEXT_EFFECT_TOO_LONG);
            }
        }
    }

    /**
     * B18: the length of a text as shoppers read it (tags removed, entities decoded, trimmed).
     */
    public static function plainLength(mixed $text): int
    {
        return is_string($text) ? mb_strlen(trim(html_entity_decode(strip_tags($text), ENT_QUOTES | ENT_HTML5, 'UTF-8'))) : 0;
    }

    /**
     * B18: a product listing's card hover effect — null when unset or `none`; the second image
     * only where the cards are product cards.
     */
    private function cardHover(string $type, mixed $value, string $path, ?string $id): ?string
    {
        if ($value === null || $value === 'none') {
            return null;
        }
        if (! in_array($value, ElementRegistry::CARD_HOVER_EFFECTS, true)) {
            $this->error($path, $id, 'Choose one of: '.implode(', ', ElementRegistry::CARD_HOVER_EFFECTS).'.');

            return null;
        }
        if ($value === 'second_image' && ! in_array($type, ElementRegistry::CARD_HOVER_SECOND_IMAGE, true)) {
            $this->error($path, $id, 'Only product cards have a second picture to show.');

            return null;
        }

        return $value;
    }

    /**
     * visibility, hidden, schedule, translations — and style.
     *
     * @param  array<string, mixed>  $node
     * @param  array<string, int>  $translatable  field => max length
     * @param  bool  $backgroundVideo  B6: sections and inner rows may have a background video
     * @param  bool  $parallax  B9: sections may have a parallax background
     * @return array<string, mixed>
     */
    private function common(array $node, string $path, ?string $id, array $translatable, bool $backgroundVideo = false, bool $parallax = false): array
    {
        $visibility = [];
        $raw = is_array($node['visibility'] ?? null) ? $node['visibility'] : [];
        foreach (self::DEVICES as $device) {
            $value = $raw[$device] ?? true;
            if (! is_bool($value)) {
                $this->error("{$path}.visibility.{$device}", $id, 'Visibility per device is true or false.');
                $value = true;
            }
            $visibility[$device] = $value;
        }

        $hidden = $node['hidden'] ?? false;
        if (! is_bool($hidden)) {
            $this->error("{$path}.hidden", $id, 'Hidden is true or false.');
            $hidden = false;
        }

        // U1: no videos behind an application page.
        return [
            'style' => StyleSchema::normalize($node['style'] ?? null, $backgroundVideo && $this->context !== 'app', $parallax),
            'visibility' => $visibility,
            'hidden' => $hidden,
            'schedule' => $this->schedule($node['schedule'] ?? null, "{$path}.schedule", $id),
            'translations' => $this->translations($node['translations'] ?? null, $translatable, "{$path}.translations", $id),
            ...$this->audience($node, $path, $id),
            ...$this->marks($node, $path, $id),
        ];
    }

    /**
     * U3: the name people gave a section, column or element in the editor, and whether it is
     * locked there (the editor changes nothing in it until it is unlocked: an aid, no permission).
     * Each kept only when set, so older documents normalize unchanged.
     *
     * @param  array<string, mixed>  $node
     * @return array{name?: string, locked?: true}
     */
    private function marks(array $node, string $path, ?string $id): array
    {
        $marks = [];
        $name = $node['name'] ?? null;
        if ($name !== null) {
            if (! is_string($name) || mb_strlen(trim($name)) > self::NAME_MAX) {
                $this->error("{$path}.name", $id, 'The name is a text of at most '.self::NAME_MAX.' characters.');
            } elseif (trim($name) !== '') {
                $marks['name'] = trim($name);
            }
        }
        $locked = $node['locked'] ?? false;
        if (! is_bool($locked)) {
            $this->error("{$path}.locked", $id, 'Locked is true or false.');
        } elseif ($locked) {
            $marks['locked'] = true;
        }

        return $marks;
    }

    /**
     * B13: who sees the node — `['audience' => …]` when set, else nothing (older documents
     * normalize unchanged).
     *
     * @param  array<string, mixed>  $node
     * @return array{audience?: array<string, mixed>}
     */
    private function audience(array $node, string $path, ?string $id): array
    {
        if ($this->context === 'app' && ($node['audience'] ?? null) !== null) {
            // U1: staff see one design; who may do what are permissions.
            $this->error("{$path}.audience", $id, 'An application page looks the same for everyone who may open it.', self::APP_NOT_ALLOWED);

            return [];
        }
        $audience = AudienceRules::normalize(
            $node['audience'] ?? null,
            fn (string $at, string $message) => $this->error("{$path}.{$at}", $id, $message, AudienceRules::ERROR_CODE),
        );

        return $audience === null ? [] : ['audience' => $audience];
    }

    /**
     * @return array{starts_at: ?string, ends_at: ?string}|null
     */
    private function schedule(mixed $value, string $path, ?string $id): ?array
    {
        if ($value === null) {
            return null;
        }
        if (! is_array($value)) {
            $this->error($path, $id, 'The schedule must be null or {starts_at, ends_at}.');

            return null;
        }

        $result = [];
        $instants = [];
        foreach (['starts_at', 'ends_at'] as $key) {
            $instant = $value[$key] ?? null;
            if ($instant === null) {
                $result[$key] = null;

                continue;
            }
            $parsed = is_string($instant) && preg_match(self::INSTANT, $instant) === 1 ? DateTimeImmutable::createFromFormat(DATE_ATOM, $this->atom($instant)) : false;
            if ($parsed === false) {
                $this->error("{$path}.{$key}", $id, 'Use an ISO 8601 date and time with a time zone, e.g. 2026-12-01T00:00:00+06:00.');
                $result[$key] = null;

                continue;
            }
            $result[$key] = $instant;
            $instants[$key] = $parsed;
        }

        if (isset($instants['starts_at'], $instants['ends_at']) && $instants['ends_at'] <= $instants['starts_at']) {
            $this->error("{$path}.ends_at", $id, 'The end of the schedule must be after its start.');
        }

        return $result['starts_at'] === null && $result['ends_at'] === null ? null : $result;
    }

    /**
     * An accepted instant in the exact DATE_ATOM shape (seconds, no fraction, ±hh:mm).
     */
    private function atom(string $instant): string
    {
        preg_match('/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2})?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})$/', $instant, $m);
        $zone = $m[3] === 'Z' ? '+00:00' : (strlen($m[3]) === 5 ? substr($m[3], 0, 3).':'.substr($m[3], 3) : $m[3]);

        return $m[1].($m[2] !== '' ? $m[2] : ':00').$zone;
    }

    /**
     * `{<locale>: {<field>: string}}` for the translatable locales and fields; blank values
     * and empty locales dropped.
     *
     * @param  array<string, int>  $fields
     * @return array<string, array<string, string>>
     */
    private function translations(mixed $value, array $fields, string $path, ?string $id): array
    {
        if ($value === null) {
            return [];
        }
        if (! is_array($value)) {
            $this->error($path, $id, 'The translations must be an object.');

            return [];
        }

        $result = [];
        foreach (LocaleContext::TRANSLATABLE as $locale) {
            if (! is_array($value[$locale] ?? null)) {
                continue;
            }
            $texts = [];
            foreach ($fields as $field => $max) {
                $text = $value[$locale][$field] ?? null;
                if ($text === null || (is_string($text) && trim($text) === '')) {
                    continue;
                }
                if (! is_string($text) || mb_strlen($text) > $max) {
                    $this->error("{$path}.{$locale}.{$field}", $id, "The translation must be text of at most {$max} characters.");

                    continue;
                }
                $texts[$field] = $text;
            }
            if ($texts !== []) {
                $result[$locale] = $texts;
            }
        }

        return $result;
    }

    private function id(array $node, string $path): ?string
    {
        $id = $node['id'] ?? null;
        if (! is_string($id) || preg_match('/'.self::ID_PATTERN.'/', $id) !== 1) {
            $this->error("{$path}.id", null, 'An id is 2–32 lower-case letters, digits, "_" or "-", starting with a letter.');

            return is_string($id) ? $id : null;
        }
        if (isset($this->ids[$id])) {
            $this->error("{$path}.id", $id, "The id \"{$id}\" is used more than once.");
        }
        $this->ids[$id] = true;

        return $id;
    }

    /**
     * @param  array<string, mixed>  $props
     * @return array<string, mixed>
     */
    private function props(string $type, array $props, string $path, ?string $id): array
    {
        $defaults = ElementRegistry::defaults($type);
        $sectionType = ElementRegistry::sectionType($type);
        if ($sectionType !== null) {
            return $this->sectionProps($sectionType, $props, $path, $id);
        }
        if (in_array($type, ElementRegistry::B4, true)) {
            return $this->b4Props($type, $props, $path, $id);
        }
        if (in_array($type, ElementRegistry::B6, true)) {
            return (new B6ElementProps(fn (string $key, string $message) => $this->error("{$path}.{$key}", $id, $message)))->normalize($type, $props);
        }
        if (in_array($type, ElementRegistry::B8A, true)) {
            return (new B8ElementProps(fn (string $key, string $message) => $this->error("{$path}.{$key}", $id, $message)))->normalize($type, $props);
        }
        if (in_array($type, ElementRegistry::B8B, true)) {
            return (new B8ElementFormProps(fn (string $key, string $message) => $this->error("{$path}.{$key}", $id, $message)))->normalize($type, $props);
        }
        if (in_array($type, ElementRegistry::P2A, true)) {
            return (new P2ElementOrderFormProps(fn (string $key, string $message) => $this->error("{$path}.{$key}", $id, $message)))->normalize($type, $props);
        }
        if (in_array($type, ElementRegistry::B17, true)) {
            return (new B17ElementProps(fn (string $key, string $message) => $this->error("{$path}.{$key}", $id, $message)))->normalize($type, $props);
        }
        if (in_array($type, ElementRegistry::B19, true)) {
            return (new B19ElementProps(fn (string $key, string $message) => $this->error("{$path}.{$key}", $id, $message)))->normalize($type, $props);
        }
        if (in_array($type, ElementRegistry::B20, true)) {
            return (new B20ElementProps(fn (string $key, string $message) => $this->error("{$path}.{$key}", $id, $message)))->normalize($type, $props);
        }
        if (in_array($type, ElementRegistry::PRODUCT, true)) {
            return (new ProductElementProps(fn (string $key, string $message) => $this->error("{$path}.{$key}", $id, $message)))->normalize($type, $props);
        }
        if (in_array($type, ElementRegistry::CHECKOUT, true)) {
            return (new CheckoutElementProps(fn (string $key, string $message) => $this->error("{$path}.{$key}", $id, $message)))->normalize($type, $props);
        }
        if (in_array($type, ElementRegistry::ORDER, true)) {
            return (new OrderElementProps(fn (string $key, string $message) => $this->error("{$path}.{$key}", $id, $message)))->normalize($type, $props);
        }
        if (in_array($type, ElementRegistry::CART, true)) {
            return (new CartElementProps(fn (string $key, string $message) => $this->error("{$path}.{$key}", $id, $message)))->normalize($type, $props);
        }
        if (in_array($type, ElementRegistry::LISTING, true)) {
            return (new ListingElementProps(fn (string $key, string $message) => $this->error("{$path}.{$key}", $id, $message)))->normalize($type, $props);
        }
        if (in_array($type, ElementRegistry::POST, true) || in_array($type, ElementRegistry::NOT_FOUND, true)) {
            return (new PagePartsElementProps(fn (string $key, string $message) => $this->error("{$path}.{$key}", $id, $message)))->normalize($type, $props);
        }
        if (in_array($type, ElementRegistry::APP, true)) {
            return (new AppElementProps(fn (string $key, string $message) => $this->error("{$path}.{$key}", $id, $message)))->on($this->page)->normalize($type, $props);
        }
        if (in_array($type, ElementRegistry::B14, true)) {
            return (new B14ElementProps(
                fn (string $key, string $message, ?string $code = null) => $this->error("{$path}.{$key}", $id, $message, $code),
                $this->context,
                $this->template,
            ))->normalize($type, $props);
        }

        // Optional texts (alt, html) may arrive as null (empty strings become null on input).
        $value = fn (string $key) => array_key_exists($key, $props)
            ? ($props[$key] === null && in_array($key, ['alt', 'html'], true) ? '' : $props[$key])
            : $defaults[$key];
        $check = function (string $key, bool $valid, string $message) use ($path, $id, $value, $defaults) {
            if ($valid) {
                return $value($key);
            }
            $this->error("{$path}.{$key}", $id, $message);

            return $defaults[$key];
        };
        $text = fn (string $key, int $min, int $max) => $check($key, is_string($value($key)) && mb_strlen(trim($value($key))) >= $min && mb_strlen($value($key)) <= $max, $min > 0 ? "Enter {$min} to {$max} characters." : "At most {$max} characters.");
        $enum = fn (string $key, array $allowed) => $check($key, in_array($value($key), $allowed, true), 'Choose one of: '.implode(', ', $allowed).'.');
        $int = fn (string $key, array $range) => $check($key, is_int($value($key)) && $value($key) >= $range[0] && $value($key) <= $range[1], "Enter a whole number from {$range[0]} to {$range[1]}.");

        return match ($type) {
            'heading' => [
                'text' => $text('text', 1, ElementRegistry::TEXT_LIMITS['heading.text']),
                'level' => $int('level', ElementRegistry::HEADING_LEVELS),
                'link' => $this->link($value('link'), false, "{$path}.link", $id),
            ],
            'text' => ['html' => $text('html', 0, ElementRegistry::TEXT_LIMITS['text.html'])],
            'image' => [
                'media_id' => $this->uuid($value('media_id'), true, "{$path}.media_id", $id),
                'alt' => $text('alt', 0, ElementRegistry::TEXT_LIMITS['image.alt']),
                'link' => $this->link($value('link'), false, "{$path}.link", $id),
                'aspect' => $enum('aspect', ElementRegistry::IMAGE_ASPECTS),
                'fit' => $enum('fit', ElementRegistry::IMAGE_FITS),
            ] + $this->phonePicture($props['mobile_media_id'] ?? null, "{$path}.mobile_media_id", $id),
            'button' => [
                'label' => $text('label', 1, ElementRegistry::TEXT_LIMITS['button.label']),
                'link' => $this->link($value('link'), true, "{$path}.link", $id) ?? $defaults['link'],
                'variant' => $enum('variant', ElementRegistry::BUTTON_VARIANTS),
                'size' => $enum('size', ElementRegistry::BUTTON_SIZES),
                'full_width' => $check('full_width', is_bool($value('full_width')), 'Full width is true or false.'),
                ...$this->buttonAction($props['action'] ?? null, "{$path}.action", $id),
            ],
            'divider' => [
                'line' => $enum('line', ElementRegistry::DIVIDER_LINES),
                'thickness' => $int('thickness', ElementRegistry::DIVIDER_THICKNESS),
                'width' => $int('width', ElementRegistry::DIVIDER_WIDTH),
                'color' => StyleSchema::color($value('color')) ?? $check('color', false, 'Use #rrggbb, #rrggbbaa or a theme colour (theme:<role>).'),
                'align' => $enum('align', ElementRegistry::DIVIDER_ALIGNS),
            ],
            default => [],
        };
    }

    /**
     * B8b: a button's `action` — kept only when it is `dismiss` (closes the popup; popups only);
     * `link` (the default) is not stored, so older documents normalize unchanged.
     *
     * @return array{action?: string}
     */
    private function buttonAction(mixed $action, string $path, ?string $id): array
    {
        if ($action === null || $action === 'link') {
            return [];
        }
        if (! in_array($action, ElementRegistry::BUTTON_ACTIONS, true)) {
            $this->error($path, $id, 'Choose one of: '.implode(', ', ElementRegistry::BUTTON_ACTIONS).'.');

            return [];
        }
        if ($this->context !== 'popup') {
            $this->error($path, $id, 'Only a button inside a popup can close it.');

            return [];
        }

        return ['action' => $action];
    }

    /**
     * RP: an image element's optional phone picture — `[]` when empty (so older documents and the
     * registry defaults round-trip unchanged), `['mobile_media_id' => uuid]` otherwise. Ownership
     * is checked by BuilderReferences like the main picture.
     *
     * @return array{mobile_media_id?: string}
     */
    private function phonePicture(mixed $value, string $path, ?string $id): array
    {
        $mediaId = $this->uuid($value, true, $path, $id);

        return $mediaId === null ? [] : ['mobile_media_id' => $mediaId];
    }

    /**
     * HD1: an optional true / false prop — `[]` when absent or null, `[key => bool]` when set.
     *
     * @param  array<string, mixed>  $props
     * @return array<string, bool>
     */
    private function optionalBool(array $props, string $key, string $path, ?string $id): array
    {
        $value = $props[$key] ?? null;
        if ($value === null) {
            return [];
        }
        if (is_bool($value)) {
            return [$key => $value];
        }
        $this->error("{$path}.{$key}", $id, 'This setting is true or false.');

        return [];
    }

    /**
     * LW: the logo's optional width — `[]` when empty, `['width' => n]` when a whole number in range.
     *
     * @return array{width?: int}
     */
    private function logoWidth(mixed $value, string $path, ?string $id): array
    {
        if ($value === null) {
            return [];
        }
        [$min, $max] = ElementRegistry::LOGO_WIDTH;
        if (is_int($value) && $value >= $min && $value <= $max) {
            return ['width' => $value];
        }
        $this->error($path, $id, "Enter a whole number from {$min} to {$max}.");

        return [];
    }

    /**
     * B4 elements' props (contract §2). Every key is present afterwards; optional texts may
     * arrive as null (stored as '' — or null for the props where null means "use the default").
     * A video stores the `provider` and `video_id` parsed from its URL; a countdown keeps only
     * the field of its source (`ends_at` for date, `promotion_id` for promotion; the other is
     * null). Ownership of referenced ids is checked by BuilderReferences.
     *
     * @param  array<string, mixed>  $props
     * @return array<string, mixed>
     */
    private function b4Props(string $type, array $props, string $path, ?string $id): array
    {
        $defaults = ElementRegistry::defaults($type);
        $raw = fn (string $key) => array_key_exists($key, $props) ? $props[$key] : $defaults[$key];
        $fail = function (string $key, string $message) use ($path, $id, $defaults) {
            $this->error("{$path}.{$key}", $id, $message);

            return $defaults[$key];
        };
        $text = function (string $key, int $min, int $max) use ($raw, $fail) {
            $value = $raw($key);
            if ($value === null && $min === 0) {
                return '';
            }
            if (is_string($value) && mb_strlen(trim($value)) >= $min && mb_strlen($value) <= $max) {
                return $value;
            }

            return $fail($key, $min > 0 ? "Enter {$min} to {$max} characters." : "At most {$max} characters.");
        };
        $nullableText = function (string $key, int $max) use ($raw, $fail) {
            $value = $raw($key);
            if ($value === null || (is_string($value) && trim($value) === '')) {
                return null;
            }

            return is_string($value) && mb_strlen($value) <= $max ? $value : $fail($key, "At most {$max} characters.");
        };
        $enum = fn (string $key, array $allowed) => in_array($raw($key), $allowed, true) ? $raw($key) : $fail($key, 'Choose one of: '.implode(', ', $allowed).'.');
        $int = fn (string $key, array $range) => is_int($raw($key)) && $raw($key) >= $range[0] && $raw($key) <= $range[1]
            ? $raw($key)
            : $fail($key, "Enter a whole number from {$range[0]} to {$range[1]}.");
        $bool = fn (string $key) => is_bool($raw($key)) ? $raw($key) : $fail($key, 'This setting is true or false.');
        $color = function (string $key) use ($raw, $fail) {
            $value = $raw($key);

            return $value === null ? null : (StyleSchema::color($value) ?? $fail($key, 'Use #rrggbb, #rrggbbaa or a theme colour (theme:<role>).'));
        };
        $link = fn (string $key, bool $required) => $this->link($raw($key), $required, "{$path}.{$key}", $id) ?? ($required ? $defaults[$key] : null);
        $uuid = function (string $key, string $message) use ($raw, $fail) {
            $value = $raw($key);

            return is_string($value) && preg_match(self::UUID, strtolower($value)) === 1 ? strtolower($value) : $fail($key, $message);
        };
        $button = function (string $key, bool $required) use ($raw, $path, $id, $defaults) {
            $value = $raw($key);
            if ($value === null && ! $required) {
                return null;
            }
            if (! is_array($value)) {
                $this->error("{$path}.{$key}", $id, 'A button needs a label and a link.');

                return $defaults[$key] ?? ['label' => 'Learn more', 'link' => ['url' => '/']];
            }
            $label = $value['label'] ?? null;
            if (! is_string($label) || trim($label) === '' || mb_strlen($label) > 60) {
                $this->error("{$path}.{$key}.label", $id, 'Enter 1 to 60 characters.');
                $label = 'Shop now';
            }

            return ['label' => $label, 'link' => $this->link($value['link'] ?? null, true, "{$path}.{$key}.link", $id) ?? ['url' => '/']];
        };

        return match ($type) {
            'video' => $this->videoProps($raw('url'), $path, $id) + [
                'title' => $text('title', 1, ElementRegistry::TRANSLATABLE['video']['title']),
                'aspect' => $enum('aspect', ElementRegistry::VIDEO_ASPECTS),
                'autoplay' => $bool('autoplay'),
                'start' => $int('start', ElementRegistry::VIDEO_START),
            ],
            'icon' => [
                'name' => $enum('name', ElementRegistry::ICONS),
                'size' => $int('size', ElementRegistry::ICON_SIZE),
                'color' => $color('color'),
                'label' => $text('label', 0, 120),
                'link' => $link('link', false),
            ],
            'countdown' => (function () use ($enum, $raw, $uuid, $text, $path, $id) {
                $source = $enum('source', ElementRegistry::COUNTDOWN_SOURCES);
                $endsAt = null;
                $promotionId = null;
                if ($source === 'promotion') {
                    $promotionId = $uuid('promotion_id', 'Choose a flash sale (a promotion with a countdown).');
                } elseif ($this->instant($raw('ends_at'))) {
                    $endsAt = $raw('ends_at');
                } else {
                    $this->error("{$path}.ends_at", $id, 'Choose when the countdown ends: an ISO 8601 date and time with a time zone, e.g. 2026-12-01T00:00:00+06:00.');
                }

                return [
                    'source' => $source,
                    'ends_at' => $endsAt,
                    'promotion_id' => $promotionId,
                    'title' => $text('title', 0, 120),
                    'expired_text' => $text('expired_text', 0, 200),
                    'style' => $enum('style', ElementRegistry::COUNTDOWN_STYLES),
                ];
            })(),
            'discount' => [
                'promotion_id' => $uuid('promotion_id', 'Choose a promotion.'),
                'title' => $text('title', 0, 120),
                'text' => $text('text', 0, 400),
                'show_code' => $bool('show_code'),
                'button_label' => $text('button_label', 0, 60),
                'link' => $link('link', false),
            ],
            'cta' => [
                'title' => $text('title', 1, 120),
                'text' => $text('text', 0, 400),
                'primary' => $button('primary', true),
                'secondary' => $button('secondary', false),
                'align' => $enum('align', ElementRegistry::ALIGNS),
            ],
            'search_box' => ['placeholder' => $text('placeholder', 0, 80), 'button_label' => $text('button_label', 0, 30)],
            'promo_card' => [
                'product_id' => $uuid('product_id', 'Choose a product.'),
                'badge' => $text('badge', 0, 24),
                'title' => $nullableText('title', 120),
                'text' => $text('text', 0, 200),
                'button_label' => $text('button_label', 0, 30),
            ],
            // LW: optional `width` (dropped when empty = width follows the height), so older documents round-trip unchanged.
            'logo' => ['height' => $int('height', ElementRegistry::LOGO_HEIGHT), 'link' => $link('link', true)]
                + $this->logoWidth($props['width'] ?? null, "{$path}.width", $id),
            'menu' => [
                'menu_id' => $uuid('menu_id', 'Choose a menu.'),
                'layout' => $enum('layout', ElementRegistry::MENU_LAYOUTS),
                'show_children' => $enum('show_children', ElementRegistry::MENU_CHILDREN[$this->context] ?? ElementRegistry::MENU_CHILDREN['header']),
            ],
            'account_link', 'wishlist_link' => ['show_label' => $bool('show_label')],
            // HD1: optional `scheme_toggle` (the light / dark switch beside the element; absent = cart on,
            // language off), stored only when set so older documents round-trip unchanged.
            'cart_icon' => ['show_count' => $bool('show_count'), 'show_total' => $bool('show_total')]
                + $this->optionalBool($props, 'scheme_toggle', $path, $id),
            'language_switch' => ['style' => $enum('style', ElementRegistry::LANGUAGE_SWITCH_STYLES)]
                + $this->optionalBool($props, 'scheme_toggle', $path, $id),
            'social_icons' => [
                'size' => $int('size', ElementRegistry::SOCIAL_ICON_SIZE),
                'style' => $enum('style', ElementRegistry::SOCIAL_ICON_STYLES),
                'color' => $color('color'),
            ],
            'payment_icons' => ['height' => $int('height', ElementRegistry::PAYMENT_ICON_HEIGHT)],
            'contact_block' => [
                'show_phone' => $bool('show_phone'),
                'show_email' => $bool('show_email'),
                'show_address' => $bool('show_address'),
                'layout' => $enum('layout', ElementRegistry::BLOCK_LAYOUTS),
            ],
            'copyright' => ['text' => $nullableText('text', 200)],
            'newsletter_form' => [
                'title' => $text('title', 0, 120),
                'text' => $text('text', 0, 300),
                'button_label' => $text('button_label', 1, 40),
                'layout' => $enum('layout', ElementRegistry::BLOCK_LAYOUTS),
            ],
            'faq_list' => ['title' => $nullableText('title', 120), 'style' => $enum('style', ElementRegistry::FAQ_STYLES)],
            'contact_form' => ['title' => $nullableText('title', 120), 'show_details' => $bool('show_details')],
            'custom_html' => ['html' => $text('html', 1, ElementRegistry::CUSTOM_HTML_MAX)],
            // announcement: the theme's announcement, no props.
            default => [],
        };
    }

    /**
     * `{url, provider, video_id}` of a video element (an error when the URL is not supported).
     *
     * @return array{url: string, provider: string, video_id: string}
     */
    private function videoProps(mixed $url, string $path, ?string $id): array
    {
        $parsed = ElementRegistry::parseVideoUrl($url);
        if ($parsed === null) {
            $this->error("{$path}.url", $id, VideoUrl::INVALID_MESSAGE);
        }

        return [
            'url' => is_string($url) ? $url : '',
            'provider' => $parsed['provider'] ?? 'youtube',
            'video_id' => $parsed['video_id'] ?? '',
        ];
    }

    /**
     * An ISO 8601 instant with a time zone (as schedules accept).
     */
    private function instant(mixed $value): bool
    {
        return is_string($value) && preg_match(self::INSTANT, $value) === 1
            && DateTimeImmutable::createFromFormat(DATE_ATOM, $this->atom($value)) !== false;
    }

    /**
     * Props of a wrapped homepage section: title, subtitle, config (the homepage section's
     * rules and normalize()) and items (banners or hand-picked records, homepage limits).
     *
     * @param  array<string, mixed>  $props
     * @return array<string, mixed>
     */
    private function sectionProps(SectionType $type, array $props, string $path, ?string $id): array
    {
        $result = [];
        foreach (['title' => 120, 'subtitle' => 255] as $key => $max) {
            $value = $props[$key] ?? null;
            if (is_string($value) && trim($value) === '') {
                $value = null;
            }
            if ($value !== null && (! is_string($value) || mb_strlen($value) > $max)) {
                $this->error("{$path}.{$key}", $id, "At most {$max} characters.");
                $value = null;
            }
            $result[$key] = $value;
        }

        $config = $props['config'] ?? [];
        if (! is_array($config)) {
            $this->error("{$path}.config", $id, 'The config must be an object.');
            $config = [];
        }
        $rules = ['config' => [SectionConfigRules::requiresConfig($type) ? 'required' : 'present', 'array']] + SectionConfigRules::for($type);
        $validator = Validator::make(['config' => $config], $rules);
        if ($validator->fails()) {
            foreach ($validator->errors()->messages() as $attribute => $messages) {
                $this->error("{$path}.{$attribute}", $id, $messages[0]);
            }
        }
        $result['config'] = $type->normalize($config);
        $result['items'] = $this->items($type, $result['config'], $props['items'] ?? [], "{$path}.items", $id);

        return $result;
    }

    /**
     * @param  array<string, mixed>  $config  normalized
     * @return list<array{item_type: string, item_id: string}>
     */
    private function items(SectionType $type, array $config, mixed $items, string $path, ?string $id): array
    {
        if (! is_array($items) || ! array_is_list($items)) {
            $this->error($path, $id, 'The items must be a list.');

            return [];
        }

        $limits = ElementRegistry::itemLimits($type);
        if ($limits === null) {
            if ($items !== []) {
                $this->error($path, $id, 'This element takes no items.');
            }

            return [];
        }
        if ($limits['item_type'] !== 'banner' && ! $type->usesManualItems($config)) {
            // Hand-picked records only exist while the source is `manual` (like the homepage).
            return [];
        }
        if ($limits['item_type'] === 'banner') {
            $limits = [...$limits, ...$type->bannerLimits($config)];
        }

        $result = [];
        $seen = [];
        foreach ($items as $i => $item) {
            $itemId = is_array($item) && is_string($item['item_id'] ?? null) ? strtolower($item['item_id']) : null;
            if (! is_array($item) || ($item['item_type'] ?? null) !== $limits['item_type'] || $itemId === null || preg_match(self::UUID, $itemId) !== 1) {
                $this->error("{$path}.{$i}", $id, "Each item is {item_type: \"{$limits['item_type']}\", item_id: <uuid>}.");

                continue;
            }
            if (isset($seen[$itemId])) {
                $this->error("{$path}.{$i}.item_id", $id, 'An item is listed twice.');

                continue;
            }
            $seen[$itemId] = true;
            $result[] = ['item_type' => $limits['item_type'], 'item_id' => $itemId];
        }

        $noun = ['banner' => 'banners', 'product' => 'products', 'category' => 'categories', 'brand' => 'brands'][$limits['item_type']];
        if (count($items) < $limits['min'] || count($items) > $limits['max']) {
            $this->error($path, $id, $limits['min'] === $limits['max']
                ? "This element needs exactly {$limits['min']} {$noun}."
                : "Choose between {$limits['min']} and {$limits['max']} {$noun}.");
        }

        return $result;
    }

    /**
     * @return array{url: string}|null
     */
    private function link(mixed $value, bool $required, string $path, ?string $id): ?array
    {
        if ($value === null && ! $required) {
            return null;
        }
        $url = is_array($value) ? ($value['url'] ?? null) : null;
        if (! is_string($url) || ! LinkTarget::isSafeElementLink($url)) {
            $this->error(is_array($value) ? "{$path}.url" : $path, $id, 'The link must be a site path such as /sale or an http(s) URL.');

            return null;
        }
        // U1: from an application page only to its own pages, or safely out of it.
        if ($this->context === 'app' && preg_match('/^http:/i', $url) === 1) {
            $this->error("{$path}.url", $id, 'The link must be a page of this application such as /customers, or an https URL.', self::APP_NOT_ALLOWED);

            return null;
        }

        return ['url' => $url];
    }

    private function uuid(mixed $value, bool $nullable, string $path, ?string $id): ?string
    {
        if ($value === null && $nullable) {
            return null;
        }
        if (! is_string($value) || preg_match(self::UUID, strtolower($value)) !== 1) {
            $this->error($path, $id, 'Choose an item from the media library.');

            return null;
        }

        return strtolower($value);
    }

    private function error(string $path, ?string $nodeId, string $message, ?string $code = null): void
    {
        if (count($this->errors) < self::MAX_ERRORS) {
            $this->errors[] = $this->entry($path, $nodeId, $message) + ($code === null ? [] : ['code' => $code]);
        }
    }

    /**
     * @return array{path: string, node_id: ?string, message: string}
     */
    private function entry(string $path, ?string $nodeId, string $message): array
    {
        return ['path' => $path, 'node_id' => $nodeId, 'message' => $message];
    }
}
