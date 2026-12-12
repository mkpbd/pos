<?php

namespace App\Modules\Webhooks\Infrastructure\Http;

use App\Modules\Shared\Infrastructure\Http\Outbound\HostGuard;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Factory as HttpFactory;
use Throwable;

/**
 * WH1: POSTs one signed delivery. The address passes the Shared host guard first (https, public
 * hosts; `webhooks.allow_*` for development) and the request connects to the checked address
 * (no DNS rebinding); redirects are not followed. 2xx = delivered. Connection errors, 408, 429
 * and 5xx can be tried again; anything else (3xx, 4xx, a refused host) cannot.
 */
final class WebhookClient
{
    public const RESPONSE_MAX = 1000;

    public function __construct(private readonly HttpFactory $http, private readonly HostGuard $guard) {}

    /**
     * @param  array<string, string>  $headers
     * @return array{ok: bool, retryable: bool, response_status: ?int, response_body: ?string, error: ?string, duration_ms: ?int}
     */
    public function post(string $url, string $body, array $headers): array
    {
        $target = $this->guard->inspect($url, (bool) config('webhooks.allow_private_hosts', false), (bool) config('webhooks.allow_insecure_http', false));
        if ($target['error'] !== null) {
            return self::failure($target['error'], $target['retryable']);
        }

        $request = $this->http->withoutRedirecting()
            ->timeout((int) config('webhooks.timeout', 10))
            ->connectTimeout((int) config('webhooks.connect_timeout', 5))
            ->withHeaders($headers + ['User-Agent' => 'EnterprisePOS-Webhooks/1.0', 'Accept' => '*/*']);
        if (filter_var($target['host'], FILTER_VALIDATE_IP) === false && defined('CURLOPT_RESOLVE')) {
            $ip = $target['ips'][0];
            $pinned = $target['host'].':'.$target['port'].':'.(str_contains($ip, ':') ? '['.$ip.']' : $ip);
            $request = $request->withOptions(['curl' => [CURLOPT_RESOLVE => [$pinned]]]);
        }

        $started = hrtime(true);
        try {
            $response = $request->withBody($body, 'application/json')->post($url);
        } catch (ConnectionException) {
            return self::failure('connection_failed', true, self::elapsed($started));
        } catch (Throwable) {
            return self::failure('request_failed', true, self::elapsed($started));
        }

        $status = $response->status();
        $ok = $status >= 200 && $status < 300;

        return [
            'ok' => $ok,
            'retryable' => ! $ok && ($status === 408 || $status === 429 || $status >= 500),
            'response_status' => $status,
            'response_body' => mb_substr((string) $response->body(), 0, self::RESPONSE_MAX),
            'error' => $ok ? null : 'http_'.$status,
            'duration_ms' => self::elapsed($started),
        ];
    }

    /**
     * @return array{ok: false, retryable: bool, response_status: null, response_body: null, error: string, duration_ms: ?int}
     */
    private static function failure(string $error, bool $retryable, ?int $durationMs = null): array
    {
        return ['ok' => false, 'retryable' => $retryable, 'response_status' => null, 'response_body' => null, 'error' => $error, 'duration_ms' => $durationMs];
    }

    private static function elapsed(int $started): int
    {
        return (int) round((hrtime(true) - $started) / 1_000_000);
    }
}
