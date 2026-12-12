<?php

namespace App\Modules\Webhooks\Application\Actions;

use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Infrastructure\Http\Outbound\HostGuard;
use App\Modules\Webhooks\Domain\WebhookSignature;
use App\Modules\Webhooks\Infrastructure\Models\WebhookEndpoint;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * WH1: add, change, remove a webhook endpoint and make it a new signing secret. The address must
 * pass the outbound host guard now (https, a host that resolves to public addresses only); it
 * is checked again on every delivery. At most `webhooks.max_endpoints` per organization.
 * Every change is audited (never the secret).
 */
final class ManageWebhookEndpoints
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly HostGuard $guard,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  array{url: string, description?: ?string, events: list<string>, is_active?: bool}  $data
     * @return array{endpoint: WebhookEndpoint, secret: string}
     */
    public function create(string $userId, array $data): array
    {
        $this->assertReachable($data['url']);

        return DB::transaction(function () use ($userId, $data) {
            $organizationId = $this->tenant->requireOrganization();
            // One at a time per organization, so the limit holds under concurrent adds.
            DB::select('SELECT pg_advisory_xact_lock(hashtext(?))', ['webhook_endpoints:'.$organizationId]);
            $max = (int) config('webhooks.max_endpoints', 20);
            if (WebhookEndpoint::query()->count() >= $max) {
                throw new BusinessRuleViolation('WEBHOOK_LIMIT_REACHED', "An organization can have at most {$max} webhook endpoints.", ['max' => $max]);
            }
            $secret = WebhookSignature::newSecret();
            $endpoint = WebhookEndpoint::query()->create([
                'url' => trim($data['url']),
                'description' => self::description($data['description'] ?? null),
                'events' => array_values(array_unique($data['events'])),
                'secret' => $secret,
                'is_active' => $data['is_active'] ?? true,
                'created_by' => $userId,
                'updated_by' => $userId,
            ]);
            $this->audit->record('webhooks.endpoint_created', $endpoint, [], self::snapshot($endpoint));

            return ['endpoint' => $endpoint, 'secret' => $secret];
        });
    }

    /**
     * @param  array{url?: string, description?: ?string, events?: list<string>, is_active?: bool}  $data
     */
    public function update(string $userId, WebhookEndpoint $endpoint, array $data): WebhookEndpoint
    {
        if (isset($data['url']) && trim($data['url']) !== $endpoint->url) {
            $this->assertReachable($data['url']);
        }

        return DB::transaction(function () use ($userId, $endpoint, $data) {
            $old = self::snapshot($endpoint);
            $endpoint->fill(array_filter([
                'url' => isset($data['url']) ? trim($data['url']) : null,
                'events' => isset($data['events']) ? array_values(array_unique($data['events'])) : null,
                'is_active' => $data['is_active'] ?? null,
            ], fn ($v) => $v !== null) + (array_key_exists('description', $data) ? ['description' => self::description($data['description'])] : []) + ['updated_by' => $userId]);
            $endpoint->save();
            $new = self::snapshot($endpoint);
            if ($old !== $new) {
                $this->audit->record('webhooks.endpoint_updated', $endpoint, $old, $new);
            }

            return $endpoint;
        });
    }

    public function delete(WebhookEndpoint $endpoint): void
    {
        DB::transaction(function () use ($endpoint) {
            $this->audit->record('webhooks.endpoint_deleted', $endpoint, self::snapshot($endpoint), []);
            $endpoint->delete();
        });
    }

    public function rotateSecret(string $userId, WebhookEndpoint $endpoint): string
    {
        $secret = WebhookSignature::newSecret();
        DB::transaction(function () use ($userId, $endpoint, $secret) {
            $endpoint->fill(['secret' => $secret, 'updated_by' => $userId])->save();
            $this->audit->record('webhooks.secret_rotated', $endpoint, [], [], ['url' => $endpoint->url]);
        });

        return $secret;
    }

    private function assertReachable(string $url): void
    {
        $target = $this->guard->inspect(trim($url), (bool) config('webhooks.allow_private_hosts', false), (bool) config('webhooks.allow_insecure_http', false));
        if ($target['error'] !== null) {
            throw ValidationException::withMessages(['url' => $target['error'] === 'host_not_found'
                ? 'This address does not resolve; check the host name.'
                : 'Use an https address on the public internet (local and private network addresses are refused).']);
        }
    }

    private static function description(?string $description): ?string
    {
        $description = trim((string) $description);

        return $description === '' ? null : $description;
    }

    /** @return array<string, mixed> */
    private static function snapshot(WebhookEndpoint $endpoint): array
    {
        return ['url' => $endpoint->url, 'description' => $endpoint->description, 'events' => $endpoint->events, 'is_active' => $endpoint->is_active];
    }
}
