<?php

namespace App\Modules\Accounting\Infrastructure\Jobs;

use App\Modules\Accounting\Application\Services\AutomaticPosting;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

/**
 * ACC1: the "Re-post" button — the same scan as `accounting:post`, for one organization.
 */
class RepostJournals implements ShouldBeUnique, ShouldQueue
{
    use Queueable;

    public int $tries = 1;

    public int $timeout = 1800;

    public function __construct(
        public readonly string $organizationId,
        public readonly ?string $from = null,
        public readonly ?string $sourceType = null,
    ) {}

    public function uniqueId(): string
    {
        return $this->organizationId;
    }

    public function handle(TenantContext $tenant, AutomaticPosting $posting): void
    {
        $tenant->runAs($this->organizationId, fn () => $posting->backfill($this->organizationId, $this->from, $this->sourceType));
    }
}
