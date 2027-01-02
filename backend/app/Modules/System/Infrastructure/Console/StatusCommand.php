<?php

namespace App\Modules\System\Infrastructure\Console;

use App\Modules\System\Application\Services\SystemStatus;
use Illuminate\Console\Command;

/**
 * OPS1: the warnings of the System status page in the terminal; the last step of an installation
 * and of an update.
 */
class StatusCommand extends Command
{
    protected $signature = 'pos:status';

    protected $description = 'List what needs attention on this server (the warnings of System status)';

    public function handle(SystemStatus $status): int
    {
        $warnings = $status->snapshot()['warnings'];
        if ($warnings === []) {
            $this->components->info('Nothing needs attention.');

            return self::SUCCESS;
        }

        $this->components->warn(count($warnings).' thing(s) need attention:');
        $this->components->bulletList(array_map(fn (array $warning) => $warning['message'].' ['.$warning['code'].']', $warnings));

        return self::FAILURE;
    }
}
