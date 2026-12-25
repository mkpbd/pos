<?php

namespace App\Modules\Storefront\Application\Builder;

use App\Modules\Cms\Application\Contracts\PageContent;
use App\Modules\OnlineCatalog\Application\Contracts\StorefrontCatalog;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Support\StaffActor;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Storefront\Application\Builder\Collaboration\BuilderEditLock;
use App\Modules\Storefront\Application\Builder\Publishing\BuilderVersionRetention;
use App\Modules\Storefront\Application\Builder\Templates\ManageBuilderTemplates;
use App\Modules\Storefront\Application\Builder\Templates\StorePageStarters;
use App\Modules\Storefront\Domain\Builder\AppPages;
use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Domain\Builder\ElementRegistry;
use App\Modules\Storefront\Domain\Builder\Experiments;
use App\Modules\Storefront\Domain\Builder\InvalidBuilderDocument;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use App\Modules\Storefront\Infrastructure\Models\BuilderVersion;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Store builder documents (B1): create (blank or from the current homepage), save the draft
 * with optimistic concurrency, publish (a new immutable version), discard the draft, restore
 * a version into the draft, delete a landing page, rename (B2). Publishing, discarding,
 * restoring, deleting and renaming are audited; what shoppers see changes only on publish (and deleting a published
 * landing page), which bumps the storefront content version through the model.
 */
class ManageBuilderDocuments
{
    public function __construct(
        private readonly PrepareBuilderContent $prepare,
        private readonly HomepageImporter $importer,
        private readonly AuditTrail $audit,
        private readonly CmsPageImporter $cmsImporter,
        private readonly SitePartsImporter $siteParts,
        private readonly PageContent $cmsPages,
        private readonly ManageBuilderTemplates $templates,
        private readonly StorefrontCatalog $catalog,
        private readonly TenantContext $tenant,
        private readonly BuilderGlobals $globals,
        private readonly BuilderReferences $references,
        private readonly StorePageStarters $starters,
        private readonly BuilderEditLock $editLock,
        private readonly BuilderVersionRetention $retention,
    ) {}

    /**
     * B4: `kind` page (home, landing:<slug>, cms:<page id>), header, footer or zone; `from`:
     * blank, homepage (home), cms (a CMS page: its title, body and FAQ / contact form) or current
     * (header / footer: today's default layout). A CMS page must exist in the organization
     * (422 CMS_PAGE_NOT_FOUND otherwise — another organization's page included).
     *
     * B5: `$content` — a draft to start from instead of `from` (start from a demo; validated
     * here like any draft), recorded as `from` in the audit.
     *
     * PB1: `source_id` (a duplicated page's source) is added to the audit when given.
     *
     * @param  array{kind: string, key: string, title: string, from?: ?string, source_id?: string}  $attributes  validated
     * @param  array<string, mixed>|null  $content
     */
    public function create(array $attributes, ?array $content = null): BuilderDocument
    {
        if (($attributes['kind'] ?? null) === BuilderDocument::KIND_POPUP) {
            return $this->createPopup($attributes['title'], $attributes['template'] ?? null, $content, $attributes['source_id'] ?? null);
        }
        if (($attributes['kind'] ?? null) === BuilderDocument::KIND_GLOBAL) {
            return $this->createGlobal($attributes['title'], $attributes['context'], is_array($attributes['section'] ?? null) ? $attributes['section'] : null, $content, $attributes['source_id'] ?? null);
        }
        $key = $attributes['key'];
        $context = BuilderDocumentSchema::contextOf($key);
        $pageId = str_starts_with($key, BuilderDocument::CMS_PREFIX) ? substr($key, strlen(BuilderDocument::CMS_PREFIX)) : null;
        $page = $pageId === null ? null : $this->cmsPages->find($pageId);
        if ($pageId !== null && $page === null) {
            throw new BusinessRuleViolation('CMS_PAGE_NOT_FOUND', 'This content page does not exist.', ['key' => $key]);
        }
        // P1b: a product zone's version for a category or a product of this organization (B22b:
        // and the product page layout's).
        $target = BuilderDocument::parseTarget($key);
        if ($target !== null && $this->catalog->existing($target['type'], [$target['id']]) === []) {
            throw new BusinessRuleViolation('ZONE_TARGET_NOT_FOUND', $target['type'] === BuilderDocument::TARGET_CATEGORY
                ? 'This category does not exist. Choose one of your categories.'
                : 'This product does not exist. Choose one of your products.', ['key' => $key, 'target_type' => $target['type'], 'target_id' => $target['id']]);
        }

        if (($attributes['from'] ?? null) === 'template' && $content === null) {
            // P2a: a new campaign page from a built-in page template (photos imported, product
            // references resolved to the chosen product), validated like any draft.
            $productId = is_string($attributes['product_id'] ?? null) ? strtolower($attributes['product_id']) : null;
            $content = $this->templates->pageContent((string) $attributes['template'], $productId)['content'];
        }
        $content = $content !== null ? ($this->prepare)($content, $context) : match ($attributes['from'] ?? 'blank') {
            'homepage' => ($this->prepare)($this->importer->document(), $context),
            // B14: a store page template's starter design. U1: an application page as it is today.
            'starter' => ($this->prepare)(($appPage = AppPages::idOf($key)) !== null ? AppPages::starter($appPage) : $this->starters->content((string) BuilderDocumentSchema::splitContext($key)[1]), $context),
            'cms' => ($this->prepare)($this->cmsImporter->document($page), $context),
            'current' => ($this->prepare)($key === BuilderDocument::HEADER ? $this->siteParts->header() : $this->siteParts->footer(), $context),
            default => BuilderDocumentSchema::blank(),
        };

        return DB::transaction(function () use ($attributes, $content, $target) {
            if ($target !== null) {
                // P1b: counted under a per-organization lock, so two editors cannot both add the 101st version.
                $this->lockZoneVersions();
            }
            if (BuilderDocument::query()->where('key', $attributes['key'])->lockForUpdate()->exists()) {
                throw new BusinessRuleViolation('DOCUMENT_EXISTS', match (true) {
                    $attributes['key'] === BuilderDocument::HOME => 'The store already has a builder home page.',
                    $attributes['kind'] === BuilderDocument::KIND_PRODUCT_LAYOUT => match ($target['type'] ?? null) {
                        BuilderDocument::TARGET_CATEGORY => 'This category already has its own product page layout.',
                        BuilderDocument::TARGET_PRODUCT => 'This product already has its own product page layout.',
                        default => 'The store already has a product page layout.',
                    },
                    $attributes['kind'] === BuilderDocument::KIND_HEADER => 'The store already has a builder header.',
                    $attributes['kind'] === BuilderDocument::KIND_FOOTER => 'The store already has a builder footer.',
                    $target !== null => $target['type'] === BuilderDocument::TARGET_CATEGORY
                        ? 'This area already has a version for this category.'
                        : 'This area already has a version for this product.',
                    $attributes['kind'] === BuilderDocument::KIND_ZONE => 'This area already has a builder design.',
                    str_starts_with($attributes['key'], BuilderDocument::CMS_PREFIX) => 'This content page is already designed with the builder.',
                    str_starts_with($attributes['key'], BuilderDocument::TEMPLATE_PREFIX) => 'This store page already has a design.',
                    $attributes['kind'] === BuilderDocument::KIND_APP => 'This page already has a design.',
                    default => 'Another landing page already uses this address.',
                }, ['key' => $attributes['key']], 409);
            }
            if ($target !== null && $this->targetedZoneCount() >= BuilderDocument::MAX_TARGETED_ZONES) {
                throw new BusinessRuleViolation(
                    'ZONE_VERSION_LIMIT',
                    'Your store already has '.BuilderDocument::MAX_TARGETED_ZONES.' area and product page versions for categories and products. Delete one you no longer need first.',
                    ['limit' => BuilderDocument::MAX_TARGETED_ZONES],
                );
            }

            $document = BuilderDocument::query()->create([
                'kind' => $attributes['kind'],
                'key' => $attributes['key'],
                'title' => $attributes['title'],
                'schema_version' => BuilderDocumentSchema::SCHEMA_VERSION,
                'draft' => $content,
                'draft_revision' => 0,
                'draft_updated_at' => CarbonImmutable::now(),
                'draft_updated_by' => StaffActor::id(),
            ]);
            $this->audit->record('storefront.builder_created', $document, [], [
                'key' => $document->key,
                'title' => $document->title,
                'from' => ($attributes['from'] ?? 'blank') === 'template' ? 'template:'.$attributes['template'] : ($attributes['from'] ?? 'blank'),
            ] + (isset($attributes['source_id']) ? ['source_id' => $attributes['source_id']] : []));

            return $document;
        });
    }

    /**
     * B8b: a new popup (`popup:<uuid>`, switched off): blank with the default settings, or from a
     * built-in popup template (its photos imported and references resolved as when applying a
     * template). Audited like any new document (`from`: blank | template:<id>).
     *
     * PB6: `$content` (a duplicated popup's draft, validated here) with `$sourceId` → `from: copy`.
     *
     * @param  array<string, mixed>|null  $content
     */
    private function createPopup(string $title, ?string $template, ?array $content = null, ?string $sourceId = null): BuilderDocument
    {
        $key = BuilderDocument::POPUP_PREFIX.strtolower((string) Str::uuid());

        return DB::transaction(function () use ($key, $title, $template, $content, $sourceId) {
            $content = match (true) {
                $content !== null => ($this->prepare)($content, 'popup'),
                $template === null => ($this->prepare)(BuilderDocumentSchema::blankPopup(), 'popup'),
                default => ($this->prepare)($this->templates->popupContent($template)['content'], 'popup'),
            };

            $document = BuilderDocument::query()->create([
                'kind' => BuilderDocument::KIND_POPUP,
                'key' => $key,
                'title' => $title,
                'schema_version' => BuilderDocumentSchema::SCHEMA_VERSION,
                'draft' => $content,
                'draft_revision' => 0,
                'draft_updated_at' => CarbonImmutable::now(),
                'draft_updated_by' => StaffActor::id(),
                'active' => false,
            ]);
            $this->audit->record('storefront.builder_created', $document, [], [
                'key' => $document->key,
                'title' => $document->title,
                'from' => $sourceId !== null ? 'copy' : ($template === null ? 'blank' : 'template:'.$template),
            ] + ($sourceId !== null ? ['source_id' => $sourceId] : []));

            return $document;
        });
    }

    /**
     * B9: a new global section (`global:<uuid>`) for `$context` (page | header | footer): blank
     * (one empty section) or from a section of a draft (`$section`, its ids kept), validated as
     * a global's content in that context. Audited (`from`: blank | section).
     *
     * PB7: `$content` (a duplicated global section's draft, validated here) with `$sourceId` →
     * `from: copy`.
     *
     * @param  array<string, mixed>|null  $section
     * @param  array<string, mixed>|null  $copy
     */
    private function createGlobal(string $title, string $context, ?array $section, ?array $copy = null, ?string $sourceId = null): BuilderDocument
    {
        $key = BuilderDocument::GLOBAL_PREFIX.strtolower((string) Str::uuid());
        // B13: a global section is no version of an A/B test.
        unset($section['experiment']);
        $content = match (true) {
            $copy !== null => $copy,
            $section === null => BuilderDocumentSchema::blankGlobal('s_'.Str::lower(Str::random(8)), 'c_'.Str::lower(Str::random(8))),
            default => ['schema_version' => BuilderDocumentSchema::SCHEMA_VERSION, 'sections' => [$section]],
        };
        $content = ($this->prepare)($content, $context, true);
        $from = $sourceId !== null ? 'copy' : ($section === null ? 'blank' : 'section');

        return DB::transaction(function () use ($key, $title, $context, $content, $from, $sourceId) {
            $document = BuilderDocument::query()->create([
                'kind' => BuilderDocument::KIND_GLOBAL,
                'key' => $key,
                'title' => $title,
                'context' => $context,
                'schema_version' => BuilderDocumentSchema::SCHEMA_VERSION,
                'draft' => $content,
                'draft_revision' => 0,
                'draft_updated_at' => CarbonImmutable::now(),
                'draft_updated_by' => StaffActor::id(),
            ]);
            $this->audit->record('storefront.builder_created', $document, [], [
                'key' => $document->key,
                'title' => $document->title,
                'context' => $context,
                'from' => $from,
            ] + ($sourceId !== null ? ['source_id' => $sourceId] : []));

            return $document;
        });
    }

    /**
     * B8b: switches a popup on or off (not versioned; needs storefront.publish, checked by the
     * route). Only a published popup can be switched on (422 POPUP_NOT_PUBLISHED); other documents
     * 422 NOT_A_POPUP. Audited; a published popup's change refreshes the storefront cache.
     */
    public function setActive(BuilderDocument $document, bool $active): BuilderDocument
    {
        if (! $document->isPopup()) {
            throw new BusinessRuleViolation('NOT_A_POPUP', 'Only popups and bars can be switched on or off.');
        }

        return DB::transaction(function () use ($document, $active) {
            $locked = $this->lock($document);
            if ($locked->active === $active) {
                return $locked;
            }
            if ($active && $locked->published_version_id === null) {
                throw new BusinessRuleViolation('POPUP_NOT_PUBLISHED', 'Publish this popup before switching it on.');
            }
            $locked->active = $active;
            $locked->save();
            $this->audit->record($active ? 'storefront.builder_popup_activated' : 'storefront.builder_popup_deactivated', $locked, ['active' => ! $active], ['active' => $active]);

            return $locked;
        });
    }

    /**
     * Replaces the draft. `$revision` is the revision the editor started from; a newer one
     * (another tab or person saved meanwhile) is 409 DRAFT_CONFLICT with the current revision.
     *
     * B4: validated in the document's context (allowed elements); without `$mayEditCustomHtml`
     * (storefront.custom_html) a draft that adds a custom HTML element or changes one's HTML is
     * 403 CUSTOM_HTML_FORBIDDEN naming the nodes — moving, hiding, restyling and deleting
     * existing ones stays possible.
     *
     * @param  array<string, mixed>  $content
     */
    public function saveDraft(BuilderDocument $document, int $revision, array $content, bool $mayEditCustomHtml = true): BuilderDocument
    {
        // B16: 423 DOCUMENT_LOCKED while someone else is editing (also publish, discard, restore, delete).
        $this->editLock->assertCanWrite($document);
        // B13: the A/B tests' status, dates and winner are the server's (start / stop / keep);
        // they come from the stored draft (a newer one is a conflict below anyway).
        $content = Experiments::withManagedFields($content, $document->draft);
        // B9: a global section is validated as one section in its own context.
        $content = ($this->prepare)($content, $document->contentContext(), $document->isGlobal());

        return DB::transaction(function () use ($document, $revision, $content, $mayEditCustomHtml) {
            $locked = $this->lock($document);
            if ($locked->draft_revision !== $revision) {
                throw new BusinessRuleViolation('DRAFT_CONFLICT', 'This page was changed elsewhere since you opened it. Reload it to continue.', ['revision' => $locked->draft_revision], 409);
            }
            if (! $mayEditCustomHtml) {
                $this->assertCustomHtmlUnchanged($locked->draft, $content);
            }

            return $this->writeDraft($locked, $content);
        });
    }

    /**
     * B23c: 422 DOCUMENT_INVALID (errors with the CHECKOUT_* codes) when a cart / checkout
     * template's content holds what those pages may not (BuilderDocumentSchema::safePageErrors).
     *
     * @param  array<string, mixed>  $content
     */
    private function assertSafePage(array $content, ?string $template): void
    {
        $errors = BuilderDocumentSchema::safePageErrors($content, $template);
        if ($errors !== []) {
            throw new InvalidBuilderDocument($errors, 'This content cannot be used on the '.($template === 'cart' ? 'cart' : 'checkout').' page.');
        }
    }

    /**
     * @param  array<string, mixed>  $before  the stored draft
     * @param  array<string, mixed>  $after  the prepared new draft
     */
    private function assertCustomHtmlUnchanged(array $before, array $after, string $message = 'You may not add or change custom HTML.'): void
    {
        $existing = [];
        BuilderDocumentSchema::walk($before, function (array $node, string $path, string $kind) use (&$existing) {
            if ($kind === 'element' && $node['type'] === 'custom_html') {
                $existing[$node['id']] = $node['props']['html'] ?? null;
            }
        });

        $errors = [];
        BuilderDocumentSchema::walk($after, function (array $node, string $path, string $kind) use ($existing, &$errors) {
            if ($kind !== 'element' || $node['type'] !== 'custom_html') {
                return;
            }
            $added = ! array_key_exists($node['id'], $existing);
            if ($added || $existing[$node['id']] !== $node['props']['html']) {
                $errors[] = [
                    'path' => $added ? $path : "{$path}.props.html",
                    'node_id' => $node['id'],
                    'message' => $added
                        ? 'Adding custom HTML needs the "Edit custom HTML" permission. You can still move, hide or delete existing custom HTML.'
                        : 'Changing custom HTML needs the "Edit custom HTML" permission. You can still move, hide or delete it.',
                    'code' => 'CUSTOM_HTML_FORBIDDEN',
                ];
            }
        });

        if ($errors !== []) {
            throw new BusinessRuleViolation('CUSTOM_HTML_FORBIDDEN', $message, ['errors' => $errors], 403);
        }
    }

    /**
     * B2: a new title (audited; an unchanged title is a no-op). The title of a published
     * page is what shoppers see in the tab, so the model refreshes the storefront cache then.
     */
    public function rename(BuilderDocument $document, string $title): BuilderDocument
    {
        $title = trim($title);

        return DB::transaction(function () use ($document, $title) {
            $locked = $this->lock($document);
            $before = $locked->title;
            if ($before === $title) {
                return $locked;
            }

            $locked->title = $title;
            $locked->save();
            $this->audit->record('storefront.builder_renamed', $locked, ['title' => $before], ['title' => $title]);

            return $locked;
        });
    }

    /**
     * Snapshots the draft as version max+1 and makes it the live page.
     */
    public function publish(BuilderDocument $document, ?string $note): BuilderDocument
    {
        $this->editLock->assertCanWrite($document);

        return DB::transaction(function () use ($document, $note) {
            $locked = $this->lock($document);

            return $this->publishLocked($locked, $locked->draft, $note, BuilderVersion::VIA_MANUAL);
        });
    }

    /**
     * B11: publishes a snapshot taken earlier (a schedule's or a review's) instead of the draft,
     * which stays as it is. The snapshot's references are checked again first: records deleted
     * since are 422 DOCUMENT_INVALID (`details.errors[]`) and nothing is published. `$context`
     * goes into the audit (schedule / review id).
     *
     * @param  array<string, mixed>  $content
     * @param  array<string, mixed>  $context
     */
    public function publishSnapshot(BuilderDocument $document, array $content, ?string $note, string $via, array $context = []): BuilderDocument
    {
        return DB::transaction(function () use ($document, $content, $note, $via, $context) {
            $locked = $this->lock($document);
            $this->references->check($content, $locked->contentContext());

            return $this->publishLocked($locked, $content, $note, $via, $context);
        });
    }

    /**
     * @param  array<string, mixed>  $content
     * @param  array<string, mixed>  $context
     */
    private function publishLocked(BuilderDocument $locked, array $content, ?string $note, string $via, array $context = []): BuilderDocument
    {
        if (($content['sections'] ?? []) === []) {
            throw new BusinessRuleViolation('DOCUMENT_EMPTY', 'Add at least one section before publishing this page.');
        }
        // U1: an application page goes live only with the parts it needs, always shown.
        if ($locked->isApp()) {
            $this->assertAppPage($locked, $content);
        }
        // B14: a store page template goes live only with its main part.
        $template = $locked->templateKey();
        if ($template !== null) {
            // CB1, OP1: a checkout or an order page made of parts needs each of the required ones.
            $parts = BuilderDocumentSchema::mainParts($content, $template);
            foreach ($parts as $core) {
                $found = BuilderDocumentSchema::coreElements($content, $template, $core);
                if ($found === []) {
                    throw new BusinessRuleViolation(BuilderDocumentSchema::CORE_MISSING, 'This store page needs its main part ('.ElementRegistry::label($core).'). Add it before publishing.', ['element' => $core]);
                }
                // Shoppers would get the page without it (a category page with no products).
                if ($found[0]['hidden']) {
                    throw new BusinessRuleViolation(BuilderDocumentSchema::CORE_MISSING, 'This store page\'s main part is hidden. Show it before publishing.', ['element' => $core, 'node_id' => $found[0]['id']]);
                }
            }
            // B23c: the cart and checkout stay usable for every shopper, and safe.
            if (in_array($template, ElementRegistry::SAFE_TEMPLATES, true)) {
                $this->assertSafePage($content, $template);
                $conditional = BuilderDocumentSchema::conditionalCheckoutInputs($content);
                foreach (array_reverse($parts) as $core) {
                    if (BuilderDocumentSchema::coreConditional($content, $template, $core)) {
                        array_unshift($conditional, ['type' => $core, 'id' => BuilderDocumentSchema::coreElements($content, $template, $core)[0]['id']]);
                    }
                }
                if ($conditional !== []) {
                    throw new BusinessRuleViolation(BuilderDocumentSchema::CORE_CONDITIONAL, 'The '.ElementRegistry::label($conditional[0]['type']).' must show to every shopper, at all times and on every device. Remove its schedule, audience or device switches (and those of the section around it) before publishing.', ['element' => $conditional[0]['type'], 'node_id' => $conditional[0]['id']]);
                }
            }
        }

        $version = BuilderVersion::query()->create([
            'document_id' => $locked->id,
            'kind' => BuilderVersion::KIND_VERSION,
            'number' => (int) BuilderVersion::query()->where('document_id', $locked->id)->max('number') + 1,
            'via' => $via,
            'schema_version' => $locked->schema_version,
            'content' => $content,
            'note' => $note === null || trim($note) === '' ? null : trim($note),
            'published_at' => CarbonImmutable::now(),
            'created_by' => StaffActor::id(),
        ]);
        $before = $locked->published_version_id;
        $locked->published_version_id = $version->id;
        $locked->save();
        $locked->setRelation('publishedVersion', $version);

        $this->audit->record('storefront.builder_published', $locked, ['published_version_id' => $before], [
            'published_version_id' => $version->id,
            'number' => $version->number,
        ], ['note' => $version->note] + ($via === BuilderVersion::VIA_MANUAL ? [] : ['via' => $via]) + $context);
        // PB4: the newest published versions (and every named one) are kept.
        $this->retention->prune($locked);

        return $locked;
    }

    /**
     * U1: 422 with the first of BuilderDocumentSchema::appPartErrors, or APP_PAGE_GONE when the
     * application has no such page (any more).
     *
     * @param  array<string, mixed>  $content
     */
    private function assertAppPage(BuilderDocument $document, array $content): void
    {
        $page = $document->appPage();
        if ($page === null) {
            throw new BusinessRuleViolation('APP_PAGE_GONE', 'The application has no such page any more, so its design cannot be published.', ['key' => $document->key]);
        }
        $error = BuilderDocumentSchema::appPartErrors($content, $page)[0] ?? null;
        if ($error !== null) {
            throw new BusinessRuleViolation($error['code'], $error['message'], ['part' => $error['part'], 'node_id' => $error['node_id']]);
        }
    }

    /**
     * The draft goes back to the published content.
     */
    public function discard(BuilderDocument $document): BuilderDocument
    {
        $this->editLock->assertCanWrite($document);

        return DB::transaction(function () use ($document) {
            $locked = $this->lock($document);
            $published = $locked->publishedVersion;
            if ($published === null) {
                throw new BusinessRuleViolation('NOTHING_PUBLISHED', 'This page has never been published, so there is nothing to go back to.', [], 409);
            }

            $locked = $this->writeDraft($locked, $published->content);
            $this->audit->record('storefront.builder_discarded', $locked, [], ['number' => $published->number]);

            return $locked;
        });
    }

    /**
     * Copies a version into the draft; it goes live only when published.
     *
     * B23a: checked like a draft save — without `$mayEditCustomHtml` (storefront.custom_html) a
     * version whose custom HTML is not in the current draft (added, or different HTML) is 403
     * CUSTOM_HTML_FORBIDDEN naming the nodes, and nothing is restored. A version that only lacks
     * custom HTML the draft has (deleting it) restores.
     */
    public function restore(BuilderDocument $document, BuilderVersion $version, bool $mayEditCustomHtml = true): BuilderDocument
    {
        $this->editLock->assertCanWrite($document);

        return DB::transaction(function () use ($document, $version, $mayEditCustomHtml) {
            $locked = $this->lock($document);
            if (! $mayEditCustomHtml) {
                $this->assertCustomHtmlUnchanged($locked->draft, $version->content, 'This version has custom HTML that is not on the page now. Restoring it needs the "Edit custom HTML" permission.');
            }
            // B23c: a cart / checkout version restores only when it is safe there.
            $this->assertSafePage($version->content, $locked->templateKey());
            $locked = $this->writeDraft($locked, $version->content);
            // B11: a draft checkpoint restores the same way (kind checkpoint, no number).
            $this->audit->record('storefront.builder_restored', $locked, [], ['version_id' => $version->id, 'number' => $version->number]
                + ($version->isCheckpoint() ? ['kind' => BuilderVersion::KIND_CHECKPOINT, 'name' => $version->name] : []));

            return $locked;
        });
    }

    /**
     * Every document but the home page (landing pages; B4: CMS page designs, header, footer and
     * zones — the store goes back to the classic rendering); the versions go with the document.
     */
    public function delete(BuilderDocument $document): void
    {
        if ($document->isHome()) {
            throw new BusinessRuleViolation('CANNOT_DELETE_HOME', 'The home page cannot be deleted. Discard its changes or publish another version instead.');
        }
        $this->editLock->assertCanWrite($document);

        DB::transaction(function () use ($document) {
            $locked = $this->lock($document);
            if ($locked->isGlobal()) {
                // B9: only while no page's draft or live version shows it.
                $usedIn = $this->globals->usage([$locked->id])[$locked->id];
                if ($usedIn !== []) {
                    throw new BusinessRuleViolation('GLOBAL_IN_USE', 'This global section is used on '.count($usedIn).' '.(count($usedIn) === 1 ? 'page' : 'pages').'. Remove it there (or detach it) first.', ['used_in' => $usedIn], 409);
                }
            }
            $snapshot = ['key' => $locked->key, 'title' => $locked->title, 'published_version_id' => $locked->published_version_id];
            // The document points at a version and the versions at the document: unhook first.
            if ($locked->published_version_id !== null) {
                $locked->published_version_id = null;
                $locked->save();
            }
            BuilderVersion::query()->where('document_id', $locked->id)->delete();
            $locked->delete();
            $this->audit->record('storefront.builder_deleted', $locked, $snapshot);
        });
    }

    private function lock(BuilderDocument $document): BuilderDocument
    {
        return BuilderDocument::query()->whereKey($document->id)->lockForUpdate()->firstOrFail();
    }

    /**
     * P1b: how many product zone versions (for a category or a product) the organization has
     * (B22b: product page layout versions share the allowance).
     */
    public function targetedZoneCount(): int
    {
        return BuilderDocument::query()->where(fn ($q) => $q
            ->where(fn ($z) => $z->where('kind', BuilderDocument::KIND_ZONE)->where('key', 'like', BuilderDocument::ZONE_PREFIX.'%@%'))
            ->orWhere(fn ($l) => $l->where('kind', BuilderDocument::KIND_PRODUCT_LAYOUT)->where('key', 'like', BuilderDocument::PRODUCT_LAYOUT.'@%')))
            ->count();
    }

    /**
     * P1b: serializes adding zone versions in this organization until the transaction ends
     * (SQLite serializes writers anyway).
     */
    private function lockZoneVersions(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::select('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', ['builder-zone-versions:'.$this->tenant->requireOrganization()]);
        }
    }

    /**
     * @param  array<string, mixed>  $content
     */
    private function writeDraft(BuilderDocument $document, array $content): BuilderDocument
    {
        $document->draft = $content;
        $document->draft_revision++;
        $document->draft_updated_at = CarbonImmutable::now();
        $document->draft_updated_by = StaffActor::id();
        $document->save();

        return $document;
    }
}
