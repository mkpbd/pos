<?php

namespace App\Modules\Storefront\Application\Builder\Publishing;

use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use App\Modules\Storefront\Infrastructure\Models\BuilderVersion;

/**
 * PB4: published versions kept per document. After each publish the newest KEEP published
 * versions stay; older ones are deleted unless they have a name (naming a version keeps it) or
 * are live. Checkpoints (saved copies) have their own limit (BuilderCheckpoints) and are not
 * touched. Version numbers are never reused (the newest version is always kept, and the next
 * number is the highest + 1).
 *
 * What goes with a deleted version: its content (restore / compare / view of that version), and
 * page insights no longer accept events sent for its number. Finished reviews and schedules that
 * produced it keep their row; their link to it is cleared by the foreign key (SET NULL). Audited
 * once per publish that removed anything: storefront.builder_versions_pruned (or
 * storefront.theme_versions_pruned for the theme).
 *
 * Call inside the publish transaction, after the new version is live.
 */
class BuilderVersionRetention
{
    public const KEEP = 50;

    public function __construct(private readonly AuditTrail $audit) {}

    /**
     * @return list<int> the numbers of the versions removed (oldest first)
     */
    public function prune(BuilderDocument $document, string $auditAction = 'storefront.builder_versions_pruned'): array
    {
        $versions = BuilderVersion::query()->publishedOnly()->where('document_id', $document->id);
        // The newest version not among the KEEP newest; nothing to do while there are KEEP or fewer.
        $cutoff = (clone $versions)->orderByDesc('number')->offset(self::KEEP)->value('number');
        if ($cutoff === null) {
            return [];
        }

        $old = (clone $versions)->where('number', '<=', $cutoff)->whereNull('name')
            ->when($document->published_version_id !== null, fn ($q) => $q->whereKeyNot($document->published_version_id))
            ->orderBy('number')->get(['id', 'number']);
        if ($old->isEmpty()) {
            return [];
        }

        BuilderVersion::query()->whereKey($old->pluck('id')->all())->delete();
        $numbers = $old->map(fn (BuilderVersion $v) => (int) $v->number)->values()->all();
        $this->audit->record($auditAction, $document, ['numbers' => $numbers, 'count' => count($numbers)], [], ['kept' => self::KEEP]);

        return $numbers;
    }
}
