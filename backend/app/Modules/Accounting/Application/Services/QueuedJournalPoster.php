<?php

namespace App\Modules\Accounting\Application\Services;

use App\Modules\Accounting\Application\Contracts\JournalPoster;
use App\Modules\Accounting\Infrastructure\Jobs\PostSourceDocument;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use Illuminate\Contracts\Bus\Dispatcher;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * ACC1: JournalPoster — queues PostSourceDocument once the caller's transaction commits. Never
 * throws into the source document's flow: a failure to queue (or, on the sync queue, to post)
 * is reported and left to the hourly `accounting:post`.
 */
class QueuedJournalPoster implements JournalPoster
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly AccountingSettings $settings,
        private readonly Dispatcher $bus,
    ) {}

    public function queue(string $sourceType, string $sourceId): void
    {
        $organizationId = $this->tenant->organizationId();
        if ($organizationId === null) {
            Log::warning('accounting.queue.no_organization', ['source_type' => $sourceType, 'source_id' => $sourceId]);

            return;
        }

        rescue(function () use ($organizationId, $sourceType, $sourceId) {
            if (! $this->settings->postingEnabled($organizationId)) {
                return;
            }

            // Dispatcher::dispatch() sends now (PendingDispatch would send on destruct, outside rescue()).
            DB::afterCommit(fn () => rescue(fn () => $this->bus->dispatch(new PostSourceDocument($organizationId, $sourceType, $sourceId))));
        });
    }
}
