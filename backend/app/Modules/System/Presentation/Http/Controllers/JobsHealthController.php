<?php

namespace App\Modules\System\Presentation\Http\Controllers;

use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\System\Application\Services\JobsHealth;
use Illuminate\Http\JsonResponse;

/**
 * OPS1: apart from `/health`, which a load balancer and the release script use: a shop whose
 * e-mails wait must raise an alarm, but it must not be taken off the network.
 */
class JobsHealthController
{
    /**
     * Background jobs health
     *
     * Returns 200 when the scheduler and the queue worker run, 503 otherwise. For an uptime monitor.
     *
     * @unauthenticated
     */
    public function __invoke(JobsHealth $jobs): JsonResponse
    {
        $checks = $jobs->checks();
        $working = ! in_array('fail', $checks, true);

        return ApiResponse::success(['status' => $working ? 'ok' : 'degraded', 'checks' => $checks], $working ? 200 : 503);
    }
}
