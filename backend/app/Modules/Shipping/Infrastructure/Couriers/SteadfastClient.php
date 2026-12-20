<?php

namespace App\Modules\Shipping\Infrastructure\Couriers;

use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * SHIP1: the Steadfast merchant API (`config('services.steadfast.base_url')`, headers
 * `Api-Key` / `Secret-Key`). Parcels are booked one by one with `POST /create_order`
 * (documented and unambiguous; the bulk endpoint's body shape differs between client
 * libraries, so it is not used). Failures become 422 `COURIER_API_ERROR` with the courier's
 * own message; keys never reach the logs.
 */
class SteadfastClient
{
    public function __construct(private readonly string $apiKey, private readonly string $secretKey) {}

    /**
     * @param  array{invoice: string, recipient_name: string, recipient_phone: string, recipient_address: string, cod_amount: string, note?: ?string, item_description?: ?string, item_quantity?: ?int}  $parcel
     * @return array{consignment_id: string, tracking_code: ?string, status: string}
     *
     * @throws BusinessRuleViolation COURIER_API_ERROR
     */
    public function createOrder(array $parcel): array
    {
        // Steadfast has no item count field.
        unset($parcel['item_quantity']);
        $body = $this->json($this->send(fn (PendingRequest $http) => $http->post('create_order', array_filter($parcel, fn ($v) => $v !== null && $v !== ''))), 'book the parcel');
        $consignment = is_array($body['consignment'] ?? null) ? $body['consignment'] : null;
        if ($consignment === null || ! isset($consignment['consignment_id'])) {
            throw $this->error($this->message($body) ?? 'Steadfast did not return a consignment.');
        }

        return [
            'consignment_id' => (string) $consignment['consignment_id'],
            'tracking_code' => isset($consignment['tracking_code']) ? mb_substr((string) $consignment['tracking_code'], 0, 60) : null,
            'status' => (string) ($consignment['status'] ?? 'in_review'),
        ];
    }

    /**
     * The current delivery status of a consignment (`delivery_status`).
     *
     * @throws BusinessRuleViolation COURIER_API_ERROR
     */
    public function statusByConsignment(string $consignmentId): string
    {
        $body = $this->json($this->send(fn (PendingRequest $http) => $http->get('status_by_cid/'.rawurlencode($consignmentId))), 'read the parcel status');
        if (! isset($body['delivery_status']) || ! is_string($body['delivery_status'])) {
            throw $this->error($this->message($body) ?? 'Steadfast did not return a delivery status.');
        }

        return $body['delivery_status'];
    }

    /**
     * The merchant balance: a cheap call to check the keys.
     *
     * @throws BusinessRuleViolation COURIER_API_ERROR
     */
    public function balance(): string
    {
        $body = $this->json($this->send(fn (PendingRequest $http) => $http->get('get_balance')), 'check the keys');
        if (! array_key_exists('current_balance', $body)) {
            throw $this->error($this->message($body) ?? 'Steadfast did not accept the keys.');
        }

        return (string) $body['current_balance'];
    }

    /**
     * @param  callable(PendingRequest): Response  $call
     */
    private function send(callable $call): Response
    {
        $http = Http::baseUrl(rtrim((string) config('services.steadfast.base_url'), '/').'/')
            ->withHeaders(['Api-Key' => $this->apiKey, 'Secret-Key' => $this->secretKey])
            ->acceptJson()->asJson()
            ->timeout((int) config('services.steadfast.timeout', 20))
            ->connectTimeout(10);

        try {
            return $call($http);
        } catch (ConnectionException $e) {
            Log::warning('Steadfast API unreachable', ['error' => $e->getMessage()]);

            throw $this->error('Steadfast could not be reached. Try again in a moment.');
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function json(Response $response, string $what): array
    {
        $body = $response->json();
        $body = is_array($body) ? $body : [];
        // Steadfast answers HTTP 200 with its own `status` field; anything but 200 there is a refusal.
        $status = isset($body['status']) && is_numeric($body['status']) ? (int) $body['status'] : $response->status();
        if ($response->failed() || $status >= 400) {
            Log::warning('Steadfast API refused a request', ['what' => $what, 'http' => $response->status(), 'status' => $status, 'message' => $this->message($body)]);
            $reason = $response->status() === 401 || $status === 401 ? 'Steadfast did not accept the API keys.' : ($this->message($body) ?? "Steadfast could not {$what} (HTTP {$response->status()}).");

            throw $this->error($reason);
        }

        return $body;
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function message(array $body): ?string
    {
        $parts = [];
        if (isset($body['message']) && is_string($body['message'])) {
            $parts[] = $body['message'];
        }
        // Laravel-style validation errors: {errors: {field: [message]}}.
        if (isset($body['errors']) && is_array($body['errors'])) {
            foreach ($body['errors'] as $messages) {
                foreach ((array) $messages as $m) {
                    if (is_string($m)) {
                        $parts[] = $m;
                    }
                }
            }
        }

        return $parts === [] ? null : mb_substr(implode(' ', array_unique($parts)), 0, 300);
    }

    private function error(string $message): BusinessRuleViolation
    {
        return new BusinessRuleViolation('COURIER_API_ERROR', $message);
    }
}
