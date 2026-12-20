<?php

namespace App\Modules\Shipping\Infrastructure\Couriers;

use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * SHIP2: the Pathao courier merchant API ("Aladdin"), as Pathao's own WooCommerce plugin
 * calls it: a token from `POST /aladdin/api/v1/external/login` (client id + secret), then
 * `POST /aladdin/api/v1/orders` to book a parcel and `GET /aladdin/api/v1/stores` for the
 * merchant's pickup stores. The status read (`GET /aladdin/api/v1/orders/{id}/info`) is
 * not in the plugin; it is the call community SDKs use. The token is cached until shortly
 * before it expires and fetched again once when Pathao answers 401. Secrets and tokens never
 * reach the logs; failures become 422 `COURIER_API_ERROR` with Pathao's own message.
 */
class PathaoClient
{
    private const PREFIX = 'aladdin/api/v1/';

    // Pathao's plugin defaults: normal delivery, parcel (not document), 0.5 kg.
    private const DELIVERY_TYPE = 48;

    private const ITEM_TYPE = 2;

    private const ITEM_WEIGHT = 0.5;

    public function __construct(
        private readonly string $clientId,
        private readonly string $clientSecret,
        private readonly bool $sandbox = false,
    ) {}

    /**
     * @param  array{invoice: string, recipient_name: string, recipient_phone: string, recipient_address: string, cod_amount: string, note?: ?string, item_description?: ?string, item_quantity?: ?int}  $parcel
     * @return array{consignment_id: string, tracking_code: ?string, status: string}
     *
     * @throws BusinessRuleViolation COURIER_API_ERROR
     */
    public function createOrder(int $storeId, array $parcel): array
    {
        // Pathao collects whole taka only: rounding a COD amount would change what the customer owes.
        if (preg_match('/^\d+(\.0+)?$/', $parcel['cod_amount']) !== 1) {
            throw $this->error("Pathao collects whole taka only; the amount to collect is {$parcel['cod_amount']}. Ship this order by hand or adjust it first.");
        }
        $order = array_filter([
            'store_id' => $storeId,
            'merchant_order_id' => $parcel['invoice'],
            'recipient_name' => $parcel['recipient_name'],
            'recipient_phone' => $parcel['recipient_phone'],
            'recipient_address' => $parcel['recipient_address'],
            'delivery_type' => self::DELIVERY_TYPE,
            'item_type' => self::ITEM_TYPE,
            'special_instruction' => $parcel['note'] ?? null,
            'item_quantity' => max(1, (int) ($parcel['item_quantity'] ?? 1)),
            'item_weight' => self::ITEM_WEIGHT,
            'item_description' => $parcel['item_description'] ?? null,
            'amount_to_collect' => (int) explode('.', $parcel['cod_amount'])[0],
        ], fn ($v) => $v !== null && $v !== '');

        $data = $this->data($this->send(fn (PendingRequest $http) => $http->post(self::PREFIX.'orders', $order)), 'book the parcel');
        if (! isset($data['consignment_id']) || (! is_string($data['consignment_id']) && ! is_int($data['consignment_id']))) {
            throw $this->error('Pathao did not return a consignment.');
        }
        $consignment = mb_substr((string) $data['consignment_id'], 0, 40);

        return [
            'consignment_id' => $consignment,
            // Pathao tracks parcels by consignment id.
            'tracking_code' => $consignment,
            'status' => is_string($data['order_status'] ?? null) && $data['order_status'] !== '' ? $data['order_status'] : 'order_created',
        ];
    }

    /**
     * The current `order_status` of a consignment.
     *
     * @throws BusinessRuleViolation COURIER_API_ERROR
     */
    public function orderStatus(string $consignmentId): string
    {
        $data = $this->data($this->send(fn (PendingRequest $http) => $http->get(self::PREFIX.'orders/'.rawurlencode($consignmentId).'/info')), 'read the parcel status');
        $status = $data['order_status'] ?? null;
        if (! is_string($status) || trim($status) === '') {
            throw $this->error('Pathao did not return a parcel status.');
        }

        return $status;
    }

    /**
     * The merchant's pickup stores: also the check that the client id and secret work.
     *
     * @return list<array{store_id: int, store_name: string}>
     *
     * @throws BusinessRuleViolation COURIER_API_ERROR
     */
    public function stores(): array
    {
        $data = $this->data($this->send(fn (PendingRequest $http) => $http->get(self::PREFIX.'stores')), 'list the stores');
        $rows = is_array($data['data'] ?? null) ? $data['data'] : [];
        $stores = [];
        foreach ($rows as $row) {
            if (is_array($row) && is_numeric($row['store_id'] ?? null)) {
                $stores[] = ['store_id' => (int) $row['store_id'], 'store_name' => mb_substr((string) ($row['store_name'] ?? ''), 0, 120)];
            }
        }

        return $stores;
    }

    /**
     * @param  callable(PendingRequest): Response  $call
     */
    private function send(callable $call): Response
    {
        try {
            $response = $call($this->http()->withToken($this->token()));
            if ($response->status() === 401) {
                // The cached token was revoked or expired early: log in again, once.
                Cache::forget($this->cacheKey());
                $response = $call($this->http()->withToken($this->token()));
            }

            return $response;
        } catch (ConnectionException $e) {
            Log::warning('Pathao API unreachable', ['error' => $e->getMessage()]);

            throw $this->error('Pathao could not be reached. Try again in a moment.');
        }
    }

    /**
     * @throws ConnectionException
     */
    private function token(): string
    {
        $cached = Cache::get($this->cacheKey());
        if (is_string($cached) && $cached !== '') {
            return $cached;
        }
        $response = $this->http()->post(self::PREFIX.'external/login', [
            'client_id' => $this->clientId,
            'client_secret' => $this->clientSecret,
        ]);
        $body = $response->json();
        $token = is_array($body) ? ($body['access_token'] ?? $body['data']['access_token'] ?? null) : null;
        if ($response->failed() || ! is_string($token) || $token === '') {
            Log::warning('Pathao login refused', ['http' => $response->status(), 'message' => is_array($body) ? $this->message($body) : null]);

            throw $this->error('Pathao did not accept the client id and secret.');
        }
        $expires = is_array($body) && is_numeric($body['expires_in'] ?? null) ? (int) $body['expires_in'] : 3600;
        Cache::put($this->cacheKey(), $token, max(60, $expires - 120));

        return $token;
    }

    private function cacheKey(): string
    {
        return 'pathao-token:'.hash('sha256', $this->baseUrl().'|'.$this->clientId.'|'.$this->clientSecret);
    }

    private function baseUrl(): string
    {
        return rtrim((string) config($this->sandbox ? 'services.pathao.sandbox_url' : 'services.pathao.base_url'), '/').'/';
    }

    private function http(): PendingRequest
    {
        return Http::baseUrl($this->baseUrl())
            ->acceptJson()->asJson()
            ->timeout((int) config('services.pathao.timeout', 20))
            ->connectTimeout(10);
    }

    /**
     * The `data` object of a successful answer.
     *
     * @return array<string, mixed>
     */
    private function data(Response $response, string $what): array
    {
        $body = $response->json();
        $body = is_array($body) ? $body : [];
        if ($response->failed()) {
            Log::warning('Pathao API refused a request', ['what' => $what, 'http' => $response->status(), 'message' => $this->message($body)]);
            $reason = $response->status() === 401 ? 'Pathao did not accept the client id and secret.' : ($this->message($body) ?? "Pathao could not {$what} (HTTP {$response->status()}).");

            throw $this->error($reason);
        }

        return is_array($body['data'] ?? null) ? $body['data'] : [];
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
