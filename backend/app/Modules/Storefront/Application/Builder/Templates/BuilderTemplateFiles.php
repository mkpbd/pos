<?php

namespace App\Modules\Storefront\Application\Builder\Templates;

use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Storefront\Application\Builder\Portability\ExportBuilderDocument;
use App\Modules\Storefront\Application\Builder\Portability\ImportBuilderDocument;
use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Domain\Builder\ElementRegistry;
use App\Modules\Storefront\Domain\Builder\Portable\PortableRefs;
use App\Modules\Storefront\Infrastructure\Models\BuilderTemplate;
use App\Modules\Storefront\Infrastructure\Models\StorefrontSettings;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use JsonException;

/**
 * B23c: the organization's own templates as a file (`pos-builder-templates`, version 1) to move
 * them to another store — the page file machinery of B16 (ExportBuilderDocument /
 * ImportBuilderDocument) for a list of templates:
 *
 * - export: `{format, version, exported_at, source: {store}, templates: [{scope, name,
 *   description, category, context, sections}], media, references}` — global sections inlined,
 *   campaign rules left out, every record id a `@ref:<type>:<n>` explained in `media` (the
 *   original pictures, ≤ 25 MB together) and `references`; no template or organization ids;
 * - import: pictures go through the media library's upload checks (identical bytes reused),
 *   records are matched by SKU / web address / name, banners created; what is missing or not
 *   allowed here (custom HTML without storefront.custom_html, elements the checks refuse) leaves
 *   the template, and a template left empty is skipped. Each one is then saved as when saving a
 *   section or page (validated in its context, 256 KB each, 100 per organization).
 *
 * Both audited (`storefront.builder_templates_exported` / `_imported`).
 */
class BuilderTemplateFiles
{
    public const FORMAT = 'pos-builder-templates';

    public const VERSION = 1;

    /** Templates in one file (the organization's limit). */
    public const MAX_TEMPLATES = ManageBuilderTemplates::MAX_ORGANIZATION_TEMPLATES;

    public function __construct(
        private readonly ManageBuilderTemplates $templates,
        private readonly ExportBuilderDocument $export,
        private readonly ImportBuilderDocument $import,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  list<string>  $ids  own template ids (another organization's or unknown: 404)
     * @return array{filename: string, body: array<string, mixed>}
     */
    public function export(array $ids): array
    {
        $ids = array_values(array_unique(array_map('strtolower', $ids)));
        $found = BuilderTemplate::query()->whereIn('id', $ids)->get()->keyBy('id');
        if ($found->count() !== count($ids)) {
            throw (new ModelNotFoundException)->setModel(BuilderTemplate::class, array_values(array_diff($ids, $found->keys()->all())));
        }

        // One content for all, so a record used by several templates is one reference.
        $sections = [];
        $counts = [];
        foreach ($ids as $id) {
            /** @var BuilderTemplate $template */
            $template = $found[$id];
            $context = (string) ($template->content['context'] ?? 'page');
            $own = $this->export->portableContent(['sections' => ManageBuilderTemplates::sectionsOf($template)], $context)['sections'] ?? [];
            $counts[$id] = count($own);
            array_push($sections, ...$own);
        }
        $portable = $this->export->encode(['sections' => $sections]);

        $list = [];
        $offset = 0;
        foreach ($ids as $id) {
            $template = $found[$id];
            $list[] = [
                'scope' => $template->scope,
                'name' => $template->name,
                'description' => $template->content['description'] ?? null,
                'category' => $template->content['category'] ?? ManageBuilderTemplates::SAVED_CATEGORY,
                'context' => $template->content['context'] ?? 'page',
                'sections' => array_slice($portable['content']['sections'] ?? [], $offset, $counts[$id]),
            ];
            $offset += $counts[$id];
        }

        $this->audit->record('storefront.builder_templates_exported', null, [], [], [
            'templates' => count($list),
            'media' => count($portable['media']),
            'media_bytes' => $portable['media_bytes'],
        ]);

        return [
            'filename' => count($list) === 1 ? self::fileName($list[0]['name']) : 'my-templates.json',
            'body' => [
                'format' => self::FORMAT,
                'version' => self::VERSION,
                'exported_at' => CarbonImmutable::now()->toIso8601String(),
                'source' => ['store' => (string) (StorefrontSettings::query()->value('site_name') ?? '')],
                'templates' => $list,
                'media' => $portable['media'],
                'references' => $portable['references'],
            ],
        ];
    }

    /**
     * @return array{templates: list<BuilderTemplate>, mapped: array<string, int>, missing: list<array{type: string, name: string}>, dropped_elements: list<array{type: string, count: int}>, skipped: list<string>}
     */
    public function import(UploadedFile $file, bool $mayEditCustomHtml): array
    {
        $data = $this->read($file);
        if (BuilderTemplate::query()->count() + count($data['templates']) > ManageBuilderTemplates::MAX_ORGANIZATION_TEMPLATES) {
            throw new BusinessRuleViolation('TEMPLATE_LIMIT_REACHED', 'This file holds '.count($data['templates']).' templates, more than you have room for (at most '.ManageBuilderTemplates::MAX_ORGANIZATION_TEMPLATES.'). Delete some first.');
        }
        $categories = $this->templates->categories();

        $missing = [];
        $mapped = array_fill_keys(['media', 'products', 'categories', 'brands', 'banners', 'menus', 'blog_categories', 'promotions'], 0);
        $ids = $this->import->importMedia($data['media'], $missing, $mapped);

        return DB::transaction(function () use ($data, $mayEditCustomHtml, $categories, $ids, $missing, $mapped) {
            $ids += $this->import->mapReferences($data['references'], $ids, $missing, $mapped);
            $dropped = [];
            $created = [];
            $skipped = [];
            foreach ($data['templates'] as $entry) {
                $name = trim($entry['name']);
                $before = self::elementCount($entry['sections']);
                [$content, $lost] = PortableRefs::decode(['sections' => $entry['sections']], $ids);
                foreach ($lost as $type => $count) {
                    $dropped[$type] = ($dropped[$type] ?? 0) + $count;
                }
                if (! $mayEditCustomHtml) {
                    $content = PortableRefs::removeElementType($content, 'custom_html', $dropped);
                }
                $sections = [];
                foreach ($content['sections'] ?? [] as $section) {
                    if (is_array($section)) {
                        unset($section['experiment']);
                        $sections[] = $section;
                    }
                }
                if ($sections !== []) {
                    $sections = $this->import->fit(['schema_version' => BuilderDocumentSchema::SCHEMA_VERSION, 'sections' => $sections], $entry['context'], false, $dropped)['sections'] ?? [];
                }
                // Nothing left of it (every element was missing or not allowed here): skipped.
                if ($sections === [] || ($entry['scope'] === 'section' && count($sections) !== 1) || ($before > 0 && self::elementCount($sections) === 0)) {
                    $skipped[] = $name;

                    continue;
                }
                $category = in_array($entry['category'] ?? null, $categories, true) ? $entry['category'] : null;
                $templateContent = $this->templates->content($entry['scope'], $entry['context'], $sections, true, [
                    'description' => $entry['description'] ?? null,
                    'category' => $category,
                ]);
                $created[] = $this->templates->create($entry['scope'], $name, $templateContent, 'storefront.builder_template_saved', [
                    'context' => $entry['context'],
                    'from' => 'import',
                ]);
            }

            $droppedList = [];
            foreach ($dropped as $type => $count) {
                $droppedList[] = ['type' => (string) $type, 'count' => $count];
            }
            $this->audit->record('storefront.builder_templates_imported', null, [], [], [
                'source_store' => $data['source']['store'] ?? null,
                'templates' => count($created),
                'skipped' => count($skipped),
                'mapped' => $mapped,
                'missing' => count($missing),
                'dropped_elements' => array_sum($dropped),
            ]);

            return ['templates' => $created, 'mapped' => $mapped, 'missing' => $missing, 'dropped_elements' => $droppedList, 'skipped' => $skipped];
        });
    }

    /**
     * The file, checked: 422 IMPORT_TOO_LARGE / IMPORT_INVALID (`details.reason`).
     *
     * @return array{templates: list<array<string, mixed>>, media: list<array<string, mixed>>, references: array<string, mixed>, source: array<string, mixed>}
     */
    private function read(UploadedFile $file): array
    {
        if ((int) $file->getSize() > ImportBuilderDocument::MAX_FILE_BYTES) {
            throw self::tooLarge();
        }
        $invalid = fn (string $reason, string $message = 'This file is not a templates file downloaded from a store builder.') => new BusinessRuleViolation('IMPORT_INVALID', $message, ['reason' => $reason]);
        try {
            $data = json_decode((string) file_get_contents((string) $file->getRealPath()), true, 512, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            throw $invalid('not_json');
        }
        if (! is_array($data) || ($data['format'] ?? null) !== self::FORMAT) {
            throw $invalid('format');
        }
        if (($data['version'] ?? null) !== self::VERSION) {
            throw $invalid('version', 'This templates file was made by a newer version of the store builder. Update and try again.');
        }
        $validator = Validator::make($data, [
            'templates' => ['required', 'array', 'list', 'min:1', 'max:'.self::MAX_TEMPLATES],
            'templates.*' => ['array'],
            'templates.*.scope' => ['required', 'string', 'in:section,page'],
            'templates.*.name' => ['required', 'string', 'max:120'],
            'templates.*.description' => ['nullable', 'string', 'max:300'],
            'templates.*.category' => ['nullable', 'string', 'max:40'],
            'templates.*.context' => ['required', 'string', 'in:'.implode(',', ElementRegistry::CONTEXTS)],
            'templates.*.sections' => ['required', 'array', 'list'],
            'media' => ['present', 'array', 'list'],
            'media.*' => ['array'],
            'media.*.ref' => ['required', 'string', 'regex:/^@ref:media:[1-9][0-9]{0,5}$/'],
            'media.*.data' => ['required', 'string'],
            'references' => ['present', 'array'],
            'source' => ['sometimes', 'array'],
        ]);
        if ($validator->fails()) {
            throw new BusinessRuleViolation('IMPORT_INVALID', 'This templates file is damaged or incomplete.', ['reason' => 'structure', 'errors' => $validator->errors()->toArray()]);
        }
        $bytes = 0;
        foreach ($data['media'] as $media) {
            $bytes += (int) (strlen($media['data']) * 3 / 4);
        }
        if ($bytes > ExportBuilderDocument::MAX_MEDIA_BYTES + 1024) {
            throw self::tooLarge();
        }
        $data['source'] = is_array($data['source'] ?? null) ? $data['source'] : [];

        return $data;
    }

    private static function tooLarge(): BusinessRuleViolation
    {
        return new BusinessRuleViolation('IMPORT_TOO_LARGE', 'This file is too large. A templates file can be up to 30 MB with up to 25 MB of pictures.', [
            'limit_bytes' => ImportBuilderDocument::MAX_FILE_BYTES,
            'media_limit_bytes' => ExportBuilderDocument::MAX_MEDIA_BYTES,
        ]);
    }

    /**
     * @param  array<mixed>  $sections
     */
    private static function elementCount(array $sections): int
    {
        $count = 0;
        BuilderDocumentSchema::walk(['sections' => array_values(array_filter($sections, 'is_array'))], function (array $node, string $path, string $kind) use (&$count) {
            if ($kind === 'element') {
                $count++;
            }
        });

        return $count;
    }

    private static function fileName(string $name): string
    {
        $slug = Str::slug($name);

        return ($slug === '' ? 'template' : Str::limit($slug, 80, '')).'.json';
    }
}
