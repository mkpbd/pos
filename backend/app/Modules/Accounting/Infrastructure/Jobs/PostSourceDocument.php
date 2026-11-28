<?php

namespace App\Modules\Accounting\Infrastructure\Jobs;

use App\Modules\Accounting\Application\Services\AutomaticPosting;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

/**
 * ACC1: posts the journal of one source document (queued after the source's transaction
 * commits). Idempotent — a journal already there is left alone — so retries are safe; each
 * failed attempt is recorded in accounting_posting_failures and the hourly `accounting:post`
 * picks up whatever is still unposted.
 */
class PostSourceDocument implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public int $timeout = 120;

    public function __construct(
        public readonly string $organizationId,
        public readonly string $sourceType,
        public readonly string $sourceId,
    ) {}

    /** @return list<int> */
    public function backoff(): array
    {
        return [60, 300];
    }

    public function handle(TenantContext $tenant, AutomaticPosting $posting): void
    {
        $tenant->runAs($this->organizationId, fn () => $posting->post($this->organizationId, $this->sourceType, $this->sourceId));
    }
}
