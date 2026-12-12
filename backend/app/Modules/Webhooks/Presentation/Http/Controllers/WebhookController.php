<?php

namespace App\Modules\Webhooks\Presentation\Http\Controllers;

use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Webhooks\Application\Actions\ManageWebhookEndpoints;
use App\Modules\Webhooks\Application\Actions\SendWebhookDeliveries;
use App\Modules\Webhooks\Domain\WebhookEvents;
use App\Modules\Webhooks\Infrastructure\Models\WebhookDelivery;
use App\Modules\Webhooks\Infrastructure\Models\WebhookEndpoint;
use App\Modules\Webhooks\Presentation\Http\Requests\SaveWebhookEndpointRequest;
use App\Modules\Webhooks\Presentation\Http\Support\WebhookPresenter;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Validation\Rule;

/**
 * @tags Webhooks
 *
 * WH1: outbound webhooks (`webhooks.manage`). Events are POSTed as signed JSON to the shop's
 * endpoints; see the API documentation for the envelope and the signature.
 */
class WebhookController
{
    public function __construct(private readonly WebhookPresenter $presenter) {}

    /**
     * List endpoints
     *
     * Every endpoint with its last delivery; `meta.events` lists the events one can subscribe to.
     */
    public function index(): JsonResponse
    {
        $endpoints = WebhookEndpoint::query()->orderBy('created_at')->orderBy('id')->get();
        $last = WebhookDelivery::query()->whereIn('webhook_endpoint_id', $endpoints->pluck('id'))
            ->orderByDesc('created_at')->orderByDesc('id')->get()->unique('webhook_endpoint_id')->keyBy('webhook_endpoint_id');

        return ApiResponse::success(
            $endpoints->map(fn (WebhookEndpoint $e) => $this->presenter->endpoint($e->setRelation('lastDelivery', $last->get($e->id))))->values(),
            meta: ['events' => WebhookEvents::catalog(), 'max_endpoints' => (int) config('webhooks.max_endpoints', 20)],
        );
    }

    /**
     * Add an endpoint
     *
     * Returns the endpoint and its signing `secret` — shown this once.
     */
    public function store(SaveWebhookEndpointRequest $request, ManageWebhookEndpoints $manage): JsonResponse
    {
        ['endpoint' => $endpoint, 'secret' => $secret] = $manage->create((string) $request->user()->getAuthIdentifier(), $request->validated());

        return ApiResponse::created($this->presenter->endpoint($endpoint) + ['secret' => $secret]);
    }

    public function update(SaveWebhookEndpointRequest $request, WebhookEndpoint $endpoint, ManageWebhookEndpoints $manage): JsonResponse
    {
        return ApiResponse::success($this->presenter->endpoint($manage->update((string) $request->user()->getAuthIdentifier(), $endpoint, $request->validated())));
    }

    /**
     * Remove an endpoint
     *
     * Its delivery history goes with it.
     */
    public function destroy(WebhookEndpoint $endpoint, ManageWebhookEndpoints $manage): JsonResponse
    {
        $manage->delete($endpoint);

        return ApiResponse::noContent();
    }

    /**
     * New signing secret
     *
     * The old secret stops working at once; the new one is shown this once.
     */
    public function rotateSecret(Request $request, WebhookEndpoint $endpoint, ManageWebhookEndpoints $manage): JsonResponse
    {
        $secret = $manage->rotateSecret((string) $request->user()->getAuthIdentifier(), $endpoint);

        return ApiResponse::success($this->presenter->endpoint($endpoint) + ['secret' => $secret]);
    }

    /**
     * Send a test event
     *
     * A `ping` sent right away (one try) → the delivery with the receiver's status and answer.
     */
    public function test(Request $request, WebhookEndpoint $endpoint, SendWebhookDeliveries $send): JsonResponse
    {
        return ApiResponse::success($this->presenter->delivery($send->test($endpoint, (string) $request->user()->name), true));
    }

    /**
     * An endpoint's deliveries
     *
     * Newest first, paginated; `status` and `event` filter.
     */
    public function deliveries(Request $request, WebhookEndpoint $endpoint): JsonResponse
    {
        $request->validate([
            'status' => ['sometimes', Rule::in(WebhookDelivery::STATUSES)],
            'event' => ['sometimes', 'string', Rule::in([...WebhookEvents::keys(), WebhookEvents::PING])],
        ]);
        $page = $endpoint->deliveries()
            ->when($request->query('status'), fn (Builder $q, string $v) => $q->where('status', $v))
            ->when($request->query('event'), fn (Builder $q, string $v) => $q->where('event', $v))
            ->orderByDesc('created_at')->orderByDesc('id')
            ->paginate(ListQuery::perPage($request));

        return ApiResponse::paginated($page, fn (WebhookDelivery $d) => new JsonResource($this->presenter->delivery($d)));
    }

    /** One delivery with the payload sent and the receiver's answer. */
    public function delivery(WebhookDelivery $delivery): JsonResponse
    {
        return ApiResponse::success($this->presenter->delivery($delivery, true));
    }

    /**
     * Send a failed delivery again
     *
     * Queued with the same envelope and event id. `WEBHOOK_NOT_FAILED`, `WEBHOOK_ENDPOINT_OFF`.
     */
    public function retry(WebhookDelivery $delivery, SendWebhookDeliveries $send): JsonResponse
    {
        return ApiResponse::success($this->presenter->delivery($send->retry($delivery)));
    }
}
