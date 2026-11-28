<?php

namespace App\Modules\Accounting\Infrastructure\Console;

use App\Modules\Accounting\Application\Posting\PostingRules;
use App\Modules\Accounting\Application\Services\AutomaticPosting;
use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use Illuminate\Console\Command;

/**
 * ACC1: the hourly safety net — posts every source document on or after posted_from (or
 * --from) that has no journal yet, for every active organization with posting on. Idempotent.
 */
class PostJournalsCommand extends Command
{
    protected $signature = 'accounting:post {--from= : Y-m-d, overrides posted_from (backfill)} {--source= : one source type} {--organization= : one organization id}';

    protected $description = 'Post journals for source documents that have none yet';

    public function handle(OrganizationDirectory $organizations, AutomaticPosting $posting, PostingRules $rules, TenantContext $tenant): int
    {
        $from = $this->option('from');
        if ($from !== null && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $from) !== 1) {
            $this->error('--from must be a date (Y-m-d).');

            return self::INVALID;
        }
        $source = $this->option('source');
        if ($source !== null && ! $rules->has((string) $source)) {
            $this->error("Unknown source type \"{$source}\".");

            return self::INVALID;
        }

        $ids = $this->option('organization') !== null ? [(string) $this->option('organization')] : $organizations->activeIds();
        $posted = $failed = 0;
        foreach ($ids as $organizationId) {
            $result = $tenant->runAs($organizationId, fn () => $posting->backfill($organizationId, $from, $source));
            $posted += $result['posted'];
            $failed += $result['failed'];
        }

        $this->info("Posted {$posted} journal(s); {$failed} failed.");

        return self::SUCCESS;
    }
}
