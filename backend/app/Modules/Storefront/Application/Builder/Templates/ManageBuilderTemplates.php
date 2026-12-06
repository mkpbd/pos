<?php

namespace App\Modules\Storefront\Application\Builder\Templates;

use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Storefront\Application\Builder\PrepareBuilderContent;
use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Domain\Builder\BuilderJson;
use App\Modules\Storefront\Domain\Builder\ElementRegistry;
use App\Modules\Storefront\Domain\Builder\InvalidBuilderDocument;
use App\Modules\Storefront\Domain\Builder\PopupSettings;
use App\Modules\Storefront\Domain\Builder\Templates\PortableTemplate;
use App\Modules\Storefront\Infrastructure\Models\BuilderTemplate;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * B5: the store builder's template library — the built-in templates (files, BuilderTemplateLibrary)
 * plus the organization's own saved sections (`builder_templates`, organization-scoped; another
 * organization's templates are invisible).
 *
 * Applying a template ("instantiate") returns ready-to-insert sections for one document context:
 * a built-in's portable references become the organization's own records (photos imported into
 * its media library, banners created, menus looked up — TemplateReferences), every node gets a
 * fresh id, and the result is validated like any draft content (`DOCUMENT_INVALID` otherwise).
 * Nothing is saved into a document: the editor inserts the sections into its draft and autosaves.
 * Own templates keep concrete references (the organization's own media and banners).
 */
class ManageBuilderTemplates
{
    public const MAX_ORGANIZATION_TEMPLATES = 100;

    /** Encoded size of an organization template's content. */
    public const MAX_BYTES = 262144;

    public const SAVED_CATEGORY = 'saved';

    public const UUID = '/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/';

    public function __construct(
        private readonly BuilderTemplateLibrary $library,
        private readonly PrepareBuilderContent $prepare,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * Built-ins (manifest order) then the organization's own templates (newest first), filtered:
     * `scope` section | page | site, `preset` a preset key or `none`, `context` a document context
     * the template can be used in, `source` builtin | mine.
     *
     * @param  array{scope?: ?string, preset?: ?string, context?: ?string, source?: ?string}  $filters
     * @return list<array<string, mixed>>
     */
    public function list(array $filters = []): array
    {
        $builtIn = array_map(fn (array $t) => [
            'id' => $t['id'],
            'scope' => $t['scope'],
            'preset' => $t['preset'],
            'category' => $t['category'],
            'name' => $t['name'],
            'description' => $t['description'],
            'thumbnail_url' => $t['thumbnail'],
            // B7: the tall full-page preview of a site template (null for the others).
            'preview_url' => $t['preview'],
            'allowed_in' => $t['allowed_in'],
            'requires' => $t['requires'],
            'source' => 'builtin',
            'created_at' => null,
        ], $this->library->all());

        $own = BuilderTemplate::query()->orderByDesc('created_at')->orderBy('id')->get()
            ->map(fn (BuilderTemplate $t) => $this->summary($t))->all();

        return array_values(array_filter([...$builtIn, ...$own], function (array $t) use ($filters) {
            $preset = $filters['preset'] ?? null;

            return (($filters['scope'] ?? null) === null || $t['scope'] === $filters['scope'])
                && ($preset === null || $t['preset'] === ($preset === 'none' ? null : $preset))
                && (($filters['context'] ?? null) === null || in_array($filters['context'], $t['allowed_in'], true))
                && (($filters['source'] ?? null) === null || $t['source'] === $filters['source']);
        }));
    }

    /**
     * The template's sections for a document context, ready to insert into a draft:
     * `{template: {id, name, scope, source}, context, nodes: Section[], imported: {media, banners,
     * banners_reused}, repointed_links: [{url, to, count}]}` (B24b: links to pages, categories,
     * brands or products the store lacks go to the shop, TemplateLinks). Unknown (or another organization's) template: 404; a context the template
     * is not made for: 422 TEMPLATE_NOT_ALLOWED. Audited (`storefront.builder_template_used`).
     *
     * @return array<string, mixed>
     */
    public function instantiate(string $id, string $context): array
    {
        $own = preg_match(self::UUID, strtolower($id)) === 1;
        $template = $own ? BuilderTemplate::query()->find(strtolower($id)) : $this->library->find($id);
        if ($template === null) {
            throw (new ModelNotFoundException)->setModel(BuilderTemplate::class, [$id]);
        }
        $meta = $own ? $this->summary($template) : $template;
        if (! in_array($context, $meta['allowed_in'], true)) {
            throw new BusinessRuleViolation('TEMPLATE_NOT_ALLOWED', 'This template cannot be used here.', ['context' => $context, 'allowed_in' => $meta['allowed_in']]);
        }

        return DB::transaction(function () use ($own, $template, $meta, $context) {
            /** @var TemplateReferences $references */
            $references = app(TemplateReferences::class);
            $portable = $own ? self::sectionsOf($template) : $this->library->sections($meta['id'], $context);
            // B24b: links to pages, categories, brands or products this store lacks go to the shop.
            [$sections, $repointed] = app(TemplateLinks::class)->repoint(PortableTemplate::concrete($portable, $references, $this->idGenerator()));
            // B8b: a popup template brings its settings.
            $settings = $own ? null : $this->library->popupSettings($meta['id']);
            $document = ($this->prepare)(['schema_version' => BuilderDocumentSchema::SCHEMA_VERSION, ...($settings === null ? [] : ['popup' => $settings]), 'sections' => $sections], $context);
            $imported = $references->summary();

            $this->audit->record('storefront.builder_template_used', $own ? $template : null, [], [
                'template_id' => $meta['id'],
                'source' => $meta['source'] ?? 'builtin',
                'context' => $context,
                'sections' => count($document['sections']),
            ] + $imported);

            return [
                'template' => ['id' => $meta['id'], 'name' => $meta['name'], 'scope' => $meta['scope'], 'source' => $own ? 'mine' : 'builtin'],
                'context' => $context,
                'nodes' => BuilderJson::present($document)['sections'],
                'imported' => $imported,
                // B8b: the settings of a popup template (null for the others).
                'popup' => $settings === null ? null : PopupSettings::present($document['popup']),
                // B24b: `{url, to, count}` per missing address that now goes to the shop.
                'repointed_links' => $repointed,
            ];
        });
    }

    /**
     * B8b: a built-in popup template as the content of a new popup document (`{schema_version,
     * popup, sections}`, references resolved, fresh ids — not yet validated) and what was
     * imported. Unknown or non-popup template: 422 TEMPLATE_NOT_ALLOWED.
     *
     * @return array{content: array<string, mixed>, imported: array{media: int, banners: int, banners_reused: int}}
     */
    public function popupContent(string $id): array
    {
        $settings = $this->library->popupSettings($id);
        if ($settings === null) {
            throw new BusinessRuleViolation('TEMPLATE_NOT_ALLOWED', 'This template is not a popup template.', ['template' => $id]);
        }
        /** @var TemplateReferences $references */
        $references = app(TemplateReferences::class);
        [$sections] = app(TemplateLinks::class)->repoint(PortableTemplate::concrete($this->library->sections($id, 'popup'), $references, $this->idGenerator()));

        return [
            'content' => ['schema_version' => BuilderDocumentSchema::SCHEMA_VERSION, 'popup' => $settings, 'sections' => $sections],
            'imported' => $references->summary(),
        ];
    }

    /**
     * P2a: a built-in page template (scope `page`, usable on pages) as the content of a new
     * landing page (`{schema_version, sections}`, references resolved, fresh ids — not yet
     * validated); `$productId` is the product the campaign page is made for (product
     * references with source `landing`). Unknown or non-page template: 422 TEMPLATE_NOT_ALLOWED.
     *
     * @return array{content: array<string, mixed>, imported: array{media: int, banners: int, banners_reused: int}}
     */
    public function pageContent(string $id, ?string $productId): array
    {
        $template = $this->library->find($id);
        if ($template === null || $template['scope'] !== 'page' || ! in_array('page', $template['allowed_in'], true)) {
            throw new BusinessRuleViolation('TEMPLATE_NOT_ALLOWED', 'This template cannot be used for a campaign page.', ['template' => $id]);
        }
        /** @var TemplateReferences $references */
        $references = app(TemplateReferences::class);
        $references->useLandingProduct($productId);
        [$sections] = app(TemplateLinks::class)->repoint(PortableTemplate::concrete($this->library->sections($id, 'page'), $references, $this->idGenerator()));

        return [
            'content' => ['schema_version' => BuilderDocumentSchema::SCHEMA_VERSION, 'sections' => $sections],
            'imported' => $references->summary(),
        ];
    }

    /**
     * Saves a section (scope `section`) or a whole page's sections (B23c: scope `page`) as an
     * organization template. The sections are validated (and sanitized, references checked) in
     * `context`; the contexts they are valid in become its `allowed_in`. At most 100 per
     * organization (422 TEMPLATE_LIMIT_REACHED) and 256 KB each (422 TEMPLATE_TOO_LARGE). B23c:
     * custom HTML needs storefront.custom_html (403 CUSTOM_HTML_FORBIDDEN). Audited.
     *
     * @param  array{name: string, description?: ?string, scope?: string, context: string, section?: array<string, mixed>, sections?: list<array<string, mixed>>, category?: ?string}  $attributes  validated
     */
    public function save(array $attributes, bool $mayEditCustomHtml = true): BuilderTemplate
    {
        $scope = $attributes['scope'] ?? 'section';
        $sections = $scope === 'page' ? ($attributes['sections'] ?? []) : [$attributes['section'] ?? []];
        $content = $this->content($scope, $attributes['context'], $sections, $mayEditCustomHtml, [
            'description' => $attributes['description'] ?? null,
            'category' => $attributes['category'] ?? null,
        ]);

        return $this->create($scope, trim($attributes['name']), $content, 'storefront.builder_template_saved', ['context' => $content['context']]);
    }

    /**
     * B23c: name, description and category (`saved` or a built-in category) of an own template.
     * Audited (`storefront.builder_template_updated`, old and new values) when anything changed.
     *
     * @param  array{name?: string, description?: ?string, category?: string}  $attributes  validated
     */
    public function update(BuilderTemplate $template, array $attributes): BuilderTemplate
    {
        return DB::transaction(function () use ($template, $attributes) {
            $template = BuilderTemplate::query()->lockForUpdate()->findOrFail($template->id);
            $before = self::details($template);
            $content = $template->content;
            if (array_key_exists('name', $attributes)) {
                $template->name = trim((string) $attributes['name']);
            }
            if (array_key_exists('description', $attributes)) {
                $content['description'] = self::description($attributes['description']);
            }
            if (array_key_exists('category', $attributes)) {
                unset($content['category']);
                if ($attributes['category'] !== self::SAVED_CATEGORY) {
                    $content['category'] = $attributes['category'];
                }
            }
            $template->content = $content;
            $after = self::details($template);
            if ($after !== $before) {
                $template->save();
                $this->audit->record('storefront.builder_template_updated', $template, $before, $after);
            }

            return $template;
        });
    }

    /**
     * B23c: "Replace with selected section" — an own template's content from the canvas (a
     * section for a section template, a page's sections for a page template), validated as when
     * saving; name, description and category stay. 422 TEMPLATE_SCOPE_MISMATCH when the content
     * is of the other kind. Audited (`storefront.builder_template_replaced`).
     *
     * @param  array{context: string, section?: array<string, mixed>, sections?: list<array<string, mixed>>}  $attributes  validated
     */
    public function replace(BuilderTemplate $template, array $attributes, bool $mayEditCustomHtml): BuilderTemplate
    {
        $scope = (string) $template->scope;
        if (($scope === 'page') !== isset($attributes['sections'])) {
            throw new BusinessRuleViolation('TEMPLATE_SCOPE_MISMATCH', $scope === 'page'
                ? 'This template is a whole page: replace it with a page.'
                : 'This template is one section: replace it with a section.', ['scope' => $scope]);
        }
        $sections = $scope === 'page' ? $attributes['sections'] : [$attributes['section'] ?? []];
        $content = $this->content($scope, $attributes['context'], $sections, $mayEditCustomHtml, [
            'description' => $template->content['description'] ?? null,
            'category' => $template->content['category'] ?? null,
        ]);

        return DB::transaction(function () use ($template, $content) {
            $template = BuilderTemplate::query()->lockForUpdate()->findOrFail($template->id);
            $template->content = $content;
            $template->save();
            $this->audit->record('storefront.builder_template_replaced', $template, [], [
                'name' => $template->name,
                'context' => $content['context'],
                'sections' => count(self::sectionsOf($template)),
            ]);

            return $template;
        });
    }

    /**
     * B23c: a copy of an own template ("<name> (copy)"), within the organization's limit.
     * Audited (`storefront.builder_template_duplicated`).
     */
    public function duplicate(BuilderTemplate $template): BuilderTemplate
    {
        return $this->create((string) $template->scope, Str::limit($template->name.' (copy)', 120, ''), $template->content, 'storefront.builder_template_duplicated', [
            'from' => $template->id,
        ]);
    }

    /**
     * A new organization template, the limit checked under a lock (B23c: shared by save,
     * duplicate and import). Audited as `$action`.
     *
     * @param  array<string, mixed>  $content
     * @param  array<string, mixed>  $audit
     */
    public function create(string $scope, string $name, array $content, string $action, array $audit = []): BuilderTemplate
    {
        return DB::transaction(function () use ($scope, $name, $content, $action, $audit) {
            // Serialize concurrent saves of the organization so the limit holds.
            BuilderTemplate::query()->lockForUpdate()->pluck('id');
            if (BuilderTemplate::query()->count() >= self::MAX_ORGANIZATION_TEMPLATES) {
                throw self::limitReached();
            }

            $template = BuilderTemplate::query()->create([
                'scope' => $scope,
                'preset' => null,
                'name' => $name,
                'thumbnail_media_id' => null,
                'content' => $content,
            ]);
            $this->audit->record($action, $template, [], ['name' => $template->name] + $audit);

            return $template;
        });
    }

    public static function limitReached(): BusinessRuleViolation
    {
        return new BusinessRuleViolation('TEMPLATE_LIMIT_REACHED', 'You can save at most '.self::MAX_ORGANIZATION_TEMPLATES.' templates. Delete one you no longer need first.');
    }

    /**
     * B23c: the content of an organization template — `{description, category?, context,
     * allowed_in, section}` (scope section) or `{…, sections}` (scope page): the sections
     * validated in `$context` like a draft (A/B test markers and version B sections left out),
     * `allowed_in` every context they are valid in. 422 DOCUMENT_INVALID / TEMPLATE_TOO_LARGE,
     * 403 CUSTOM_HTML_FORBIDDEN without `$mayEditCustomHtml`.
     *
     * @param  list<mixed>  $sections
     * @param  array{description?: ?string, category?: ?string}  $meta
     * @return array<string, mixed>
     */
    public function content(string $scope, string $context, array $sections, bool $mayEditCustomHtml, array $meta = []): array
    {
        // B13: a template is no version of an A/B test.
        $kept = [];
        foreach ($sections as $section) {
            if (is_array($section) && is_array($section['experiment'] ?? null)) {
                if ($scope === 'page' && ($section['experiment']['arm'] ?? 'A') !== 'A') {
                    continue;
                }
                unset($section['experiment']);
            }
            $kept[] = $section;
        }
        $document = ($this->prepare)(['schema_version' => BuilderDocumentSchema::SCHEMA_VERSION, 'sections' => $kept], $context);
        if (! $mayEditCustomHtml) {
            self::assertNoCustomHtml($document);
        }
        $allowed = array_values(array_filter(ElementRegistry::CONTEXTS, function (string $candidate) use ($document, $context) {
            if ($candidate === $context) {
                return true;
            }
            try {
                BuilderDocumentSchema::normalize($document, $candidate);

                return true;
            } catch (InvalidBuilderDocument) {
                return false;
            }
        }));
        $category = $meta['category'] ?? null;
        $content = [
            'description' => self::description($meta['description'] ?? null),
            ...($category === null || $category === self::SAVED_CATEGORY ? [] : ['category' => $category]),
            'context' => $context,
            'allowed_in' => $allowed,
            ...($scope === 'page' ? ['sections' => $document['sections']] : ['section' => $document['sections'][0] ?? []]),
        ];
        $size = strlen((string) json_encode($content, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
        if ($size > self::MAX_BYTES) {
            throw new BusinessRuleViolation('TEMPLATE_TOO_LARGE', 'This '.($scope === 'page' ? 'page' : 'section').' is too large to save as a template ('.$size.' bytes; at most '.self::MAX_BYTES.').');
        }

        return $content;
    }

    /**
     * B23c: the categories an own template may have — `saved` and the built-in ones.
     *
     * @return list<string>
     */
    public function categories(): array
    {
        return array_values(array_unique([self::SAVED_CATEGORY, ...array_filter(array_column($this->library->all(), 'category'), 'is_string')]));
    }

    /**
     * The sections of an own template (one for a section template; B23c: all of a page template).
     *
     * @return list<array<string, mixed>>
     */
    public static function sectionsOf(BuilderTemplate $template): array
    {
        $content = $template->content;

        return is_array($content['sections'] ?? null) ? array_values($content['sections']) : [is_array($content['section'] ?? null) ? $content['section'] : []];
    }

    private static function description(mixed $value): ?string
    {
        $description = trim((string) ($value ?? ''));

        return $description === '' ? null : $description;
    }

    /**
     * @return array{name: string, description: ?string, category: string}
     */
    private static function details(BuilderTemplate $template): array
    {
        return [
            'name' => $template->name,
            'description' => $template->content['description'] ?? null,
            'category' => $template->content['category'] ?? self::SAVED_CATEGORY,
        ];
    }

    /**
     * 403 CUSTOM_HTML_FORBIDDEN naming the custom HTML elements.
     *
     * @param  array<string, mixed>  $document
     */
    private static function assertNoCustomHtml(array $document): void
    {
        $errors = [];
        BuilderDocumentSchema::walk($document, function (array $node, string $path, string $kind) use (&$errors) {
            if ($kind === 'element' && ($node['type'] ?? null) === 'custom_html') {
                $errors[] = [
                    'path' => $path,
                    'node_id' => is_string($node['id'] ?? null) ? $node['id'] : null,
                    'message' => 'Adding custom HTML needs the "Edit custom HTML" permission.',
                    'code' => 'CUSTOM_HTML_FORBIDDEN',
                ];
            }
        });
        if ($errors !== []) {
            throw new BusinessRuleViolation('CUSTOM_HTML_FORBIDDEN', 'This holds custom HTML, and only people allowed to use custom HTML can save it as a template.', ['errors' => $errors], 403);
        }
    }

    public function delete(BuilderTemplate $template): void
    {
        DB::transaction(function () use ($template) {
            $template->delete();
            $this->audit->record('storefront.builder_template_deleted', $template, ['name' => $template->name]);
        });
    }

    /**
     * An organization template as listed.
     *
     * @return array<string, mixed>
     */
    public function summary(BuilderTemplate $template): array
    {
        return [
            'id' => $template->id,
            'scope' => $template->scope,
            'preset' => $template->preset,
            // B23c: an own template may be filed under a built-in category.
            'category' => $template->content['category'] ?? self::SAVED_CATEGORY,
            'name' => $template->name,
            'description' => $template->content['description'] ?? null,
            'thumbnail_url' => null,
            'preview_url' => null,
            // B14: sections saved before store page templates existed fit them wherever they fit pages.
            'allowed_in' => BuilderTemplateLibrary::withTemplates((string) $template->scope, $template->content['allowed_in'] ?? [$template->content['context'] ?? 'page']),
            'requires' => [],
            'source' => 'mine',
            'created_at' => $template->created_at?->toIso8601String(),
        ];
    }

    /**
     * Fresh node ids (`s_`, `c_`, `e_` + 10 random characters), unique within one apply.
     *
     * @return callable(string): string
     */
    private function idGenerator(): callable
    {
        $used = [];

        return function (string $prefix) use (&$used): string {
            do {
                $id = $prefix.'_'.Str::lower(Str::random(10));
            } while (isset($used[$id]));
            $used[$id] = true;

            return $id;
        };
    }
}
