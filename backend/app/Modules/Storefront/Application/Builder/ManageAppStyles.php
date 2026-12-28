<?php

namespace App\Modules\Storefront\Application\Builder;

use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Support\StaffActor;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Storefront\Application\Builder\Publishing\BuilderVersionRetention;
use App\Modules\Storefront\Domain\Builder\AppStyleSchema;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use App\Modules\Storefront\Infrastructure\Models\BuilderVersion;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * U7: the admin styles under the draft → publish flow of the page builder: one builder document
 * for each organization (kind and key `app_styles`, content AppStyleSchema), its published
 * versions in `builder_versions`. The row comes with the first save; until then everybody sees the
 * admin as built, at revision 0, so reading never writes.
 *
 * Draft saves are not audited; publish, discard and restore are.
 */
class ManageAppStyles
{
    public function __construct(
        private readonly AuditTrail $audit,
        private readonly BuilderVersionRetention $retention,
    ) {}

    public function find(): ?BuilderDocument
    {
        return BuilderDocument::query()->with('publishedVersion')
            ->where('kind', BuilderDocument::KIND_APP_STYLES)->where('key', BuilderDocument::APP_STYLES)->first();
    }

    /**
     * @return array{document: ?BuilderDocument, settings: array<string, mixed>, has_unpublished_changes: bool}
     */
    public function state(): array
    {
        $document = $this->find();
        $settings = AppStyleSchema::normalize($document->draft ?? []);

        return ['document' => $document, 'settings' => $settings, 'has_unpublished_changes' => $settings !== self::live($document)];
    }

    /**
     * Replaces the draft. `$revision` is the one the editor started from (0 before the first
     * draft); a newer one is 409 DRAFT_CONFLICT with the current revision.
     *
     * @param  array<string, mixed>  $settings  validated
     */
    public function saveDraft(int $revision, array $settings): void
    {
        DB::transaction(fn () => $this->writeDraft($this->locked($revision), AppStyleSchema::normalize($settings)));
    }

    /**
     * Makes the draft what everybody in the organization sees, as version max+1. The same draft
     * published again changes nothing and makes no version.
     */
    public function publish(int $revision): void
    {
        DB::transaction(function () use ($revision) {
            $document = $this->locked($revision);
            $settings = AppStyleSchema::normalize($document->draft);
            $problems = AppStyleSchema::problems($settings);
            if ($problems !== []) {
                throw new BusinessRuleViolation('STYLE_UNREADABLE', 'With these colours parts of the admin could not be read. Choose others first.', ['problems' => $problems]);
            }
            if ($settings === self::live($document)) {
                return;
            }

            $version = BuilderVersion::query()->create([
                'document_id' => $document->id,
                'kind' => BuilderVersion::KIND_VERSION,
                'via' => BuilderVersion::VIA_MANUAL,
                'number' => (int) BuilderVersion::query()->where('document_id', $document->id)->max('number') + 1,
                'schema_version' => 1,
                'content' => $settings,
                'published_at' => CarbonImmutable::now(),
                'created_by' => StaffActor::id(),
            ]);
            $before = $document->published_version_id;
            $document->published_version_id = $version->id;
            $document->save();
            $this->audit->record('storefront.app_styles_published', $document, ['published_version_id' => $before], ['published_version_id' => $version->id, 'number' => $version->number]);
            $this->retention->prune($document, 'storefront.app_style_versions_pruned');
        });
    }

    /** The draft goes back to what is live. */
    public function discard(int $revision): void
    {
        DB::transaction(function () use ($revision) {
            $document = $this->locked($revision);
            $this->writeDraft($document, self::live($document));
            $this->audit->record('storefront.app_styles_draft_discarded', $document);
        });
    }

    /** Copies a version into the draft; it goes live when published. Another document's version: 404. */
    public function restore(int $revision, string $versionId): void
    {
        DB::transaction(function () use ($revision, $versionId) {
            $document = $this->locked($revision);
            $version = BuilderVersion::query()->where('document_id', $document->id)->whereKey($versionId)->firstOrFail();
            $this->writeDraft($document, AppStyleSchema::normalize($version->content));
            $this->audit->record('storefront.app_styles_restored', $document, [], ['version_id' => $version->id, 'number' => $version->number]);
        });
    }

    /**
     * Newest first; empty before the first publish.
     *
     * @return Collection<int, BuilderVersion>
     */
    public function versions(): Collection
    {
        return $this->find()?->versions()->orderByDesc('number')->get() ?? collect();
    }

    /**
     * What everybody sees now.
     *
     * @return array<string, mixed>
     */
    private static function live(?BuilderDocument $document): array
    {
        return AppStyleSchema::normalize($document?->publishedVersion->content ?? []);
    }

    /** The document at this revision, made when missing, locked for the transaction. */
    private function locked(int $revision): BuilderDocument
    {
        // Two first saves at once: one makes the row, the other finds it (unique organization + key).
        $id = BuilderDocument::query()->createOrFirst(
            ['kind' => BuilderDocument::KIND_APP_STYLES, 'key' => BuilderDocument::APP_STYLES],
            [
                'title' => 'Admin styles',
                'schema_version' => 1,
                'draft' => AppStyleSchema::defaults(),
                'draft_revision' => 0,
                'draft_updated_at' => CarbonImmutable::now(),
                'draft_updated_by' => StaffActor::id(),
            ],
        )->id;
        $document = BuilderDocument::query()->with('publishedVersion')->whereKey($id)->lockForUpdate()->firstOrFail();
        if ($document->draft_revision !== $revision) {
            throw new BusinessRuleViolation('DRAFT_CONFLICT', 'The styles were changed elsewhere since you opened them. Load them again to continue.', ['revision' => $document->draft_revision], 409);
        }

        return $document;
    }

    /**
     * @param  array<string, mixed>  $settings  normalized
     */
    private function writeDraft(BuilderDocument $document, array $settings): void
    {
        $document->draft = $settings;
        $document->draft_revision++;
        $document->draft_updated_at = CarbonImmutable::now();
        $document->draft_updated_by = StaffActor::id();
        $document->save();
    }
}
