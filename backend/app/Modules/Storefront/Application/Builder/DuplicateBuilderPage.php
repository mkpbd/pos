<?php

namespace App\Modules\Storefront\Application\Builder;

use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Storefront\Application\Builder\Portability\ImportBuilderDocument;
use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Domain\Builder\Experiments;
use App\Modules\Storefront\Domain\Builder\Portable\PortableRefs;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;

/**
 * PB1: "Duplicate page". A new campaign page (`landing:<slug>`) whose draft is a copy of another
 * page's current draft — the home page, a campaign page or a content page design. The copy is
 * never published; the source is only read (no lock needed, no change).
 *
 * What changes in the copy:
 * - A/B tests become drafts (status, dates and winner are the server's, as on import);
 * - custom HTML is left out without storefront.custom_html (as on import and templates);
 * - anything a campaign page may not hold (a content page's own parts) is left out by the same
 *   checks import uses (`ImportBuilderDocument::fit`).
 * What is left out is counted per element type. The new page is audited as created with
 * `from: copy`.
 *
 * PB6: a popup or bar is duplicated the same way into a new popup (`popup:<uuid>`, the server's
 * key), with the same settings, switched off and unpublished until someone publishes it.
 *
 * PB7: a global section is duplicated into a new global section (`global:<uuid>`) for the same
 * place (page, header or footer), unpublished and used by no page; its own ids are kept.
 */
class DuplicateBuilderPage
{
    public function __construct(
        private readonly ManageBuilderDocuments $documents,
        private readonly ImportBuilderDocument $import,
    ) {}

    /**
     * 422 NOT_COPYABLE for anything but a home, campaign or content page, a popup or a global
     * section; 409 DOCUMENT_EXISTS when the address is taken. `$key` is ignored for a popup or a
     * global section.
     *
     * @return array{document: BuilderDocument, dropped_elements: list<array{type: string, count: int}>}
     */
    public function __invoke(BuilderDocument $source, ?string $key, string $title, bool $mayEditCustomHtml): array
    {
        $popup = $source->kind === BuilderDocument::KIND_POPUP;
        $global = $source->kind === BuilderDocument::KIND_GLOBAL && in_array($source->context, BuilderDocument::GLOBAL_CONTEXTS, true);
        if (! $popup && ! $global && ($source->kind !== BuilderDocument::KIND_PAGE || ! in_array(BuilderDocumentSchema::contextOf($source->key), ['page', 'cms'], true))) {
            throw new BusinessRuleViolation('NOT_COPYABLE', 'Only the home page, campaign pages, content page designs, popups and global sections can be duplicated.', ['kind' => $source->kind]);
        }

        $content = is_array($source->draft) ? $source->draft : ($popup ? BuilderDocumentSchema::blankPopup() : BuilderDocumentSchema::blank());
        foreach (is_array($content['experiments'] ?? null) ? array_keys($content['experiments']) : [] as $i) {
            if (is_array($content['experiments'][$i])) {
                foreach (Experiments::MANAGED as $field) {
                    $content['experiments'][$i][$field] = $field === 'status' ? 'draft' : null;
                }
            }
        }
        /** @var array<string, int> $dropped */
        $dropped = [];
        if (! $mayEditCustomHtml) {
            $content = PortableRefs::removeElementType($content, 'custom_html', $dropped);
        }
        $context = match (true) {
            $popup => 'popup',
            $global => (string) $source->context,
            default => 'page',
        };
        $content = $this->import->fit($content, $context, $global, $dropped);

        $document = $this->documents->create([
            'kind' => $popup ? BuilderDocument::KIND_POPUP : ($global ? BuilderDocument::KIND_GLOBAL : BuilderDocument::KIND_PAGE),
            'key' => (string) $key,
            'title' => trim($title),
            'from' => 'copy',
            'source_id' => $source->id,
        ] + ($global ? ['context' => $context] : []), $content);

        $list = [];
        foreach ($dropped as $type => $count) {
            $list[] = ['type' => (string) $type, 'count' => $count];
        }

        return ['document' => $document, 'dropped_elements' => $list];
    }
}
