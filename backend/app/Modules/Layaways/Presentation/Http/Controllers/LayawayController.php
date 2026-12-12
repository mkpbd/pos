<?php

namespace App\Modules\Layaways\Presentation\Http\Controllers;

use App\Modules\Layaways\Application\Actions\AddLayawayDeposit;
use App\Modules\Layaways\Application\Actions\CancelLayaway;
use App\Modules\Layaways\Application\Actions\CompleteLayaway;
use App\Modules\Layaways\Application\Actions\CreateLayaway;
use App\Modules\Layaways\Domain\LayawayStatus;
use App\Modules\Layaways\Infrastructure\Models\Layaway;
use App\Modules\Layaways\Infrastructure\Models\LayawaySettings;
use App\Modules\Layaways\Presentation\Http\Requests\CancelLayawayRequest;
use App\Modules\Layaways\Presentation\Http\Requests\CreateLayawayRequest;
use App\Modules\Layaways\Presentation\Http\Requests\LayawaySettingsRequest;
use App\Modules\Layaways\Presentation\Http\Requests\TendersRequest;
use App\Modules\Layaways\Presentation\Http\Support\LayawayPresenter;
use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Sales\Presentation\Http\Support\SalePresenter;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * LAY1: layaways of the user's branches.
 */
class LayawayController
{
    private const SETTINGS = ['is_enabled', 'min_deposit_percent', 'max_days', 'forfeit_percent', 'reminder_days'];

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly OrganizationDirectory $organizations,
        private readonly LayawayPresenter $presenter,
    ) {}

    /**
     * The layaway program settings (anyone who sells or views sales).
     */
    public function settings(Request $request): JsonResponse
    {
        $this->assertReader($request);

        return ApiResponse::success($this->presentSettings(LayawaySettings::forOrganization($this->tenant->requireOrganization())));
    }

    /**
     * Update the layaway program settings
     */
    public function updateSettings(LayawaySettingsRequest $request, AuditTrail $audit): JsonResponse
    {
        $settings = LayawaySettings::forOrganization($this->tenant->requireOrganization());
        $old = $this->presentSettings($settings);
        $settings->fill($request->validated())->save();
        $new = $this->presentSettings($settings);
        if ($old !== $new) {
            $audit->record('layaways.settings_updated', $settings, $old, $new);
        }

        return ApiResponse::success($new);
    }

    /**
     * Layaways, newest first. Filters: `status` (open | overdue | completed | cancelled), `store_id`, `customer_id`, `q` (number or customer).
     */
    public function index(Request $request): JsonResponse
    {
        $this->assertReader($request);
        $request->validate([
            'status' => ['sometimes', Rule::in(['open', 'overdue', 'completed', 'cancelled'])],
            'store_id' => ['sometimes', 'uuid'],
            'customer_id' => ['sometimes', 'uuid'],
            'q' => ['sometimes', 'nullable', 'string', 'max:100'],
            'per_page' => ['sometimes', 'integer', 'min:1', 'max:100'],
        ]);
        $today = $this->today();
        $status = $request->query('status');

        $page = Layaway::query()
            ->withCount('lines')
            ->tap(fn (Builder $q) => $this->scope($q, $this->user($request)))
            ->when($status === 'overdue', fn (Builder $q) => $q->where('status', LayawayStatus::Open)->where('due_date', '<', $today))
            ->when($status !== null && $status !== 'overdue', fn (Builder $q) => $q->where('status', $status))
            ->when($request->query('store_id'), fn (Builder $q, string $v) => $q->where('store_id', $v))
            ->when($request->query('customer_id'), fn (Builder $q, string $v) => $q->where('customer_id', $v))
            ->when(filled($request->query('q')), function (Builder $q) use ($request) {
                $term = '%'.str_replace(['%', '_'], ['\\%', '\\_'], trim((string) $request->query('q'))).'%';
                $q->where(fn (Builder $w) => $w->where('number', 'ilike', $term)
                    ->orWhereIn('customer_id', fn ($sub) => $sub->select('id')->from('customers')->where('organization_id', $this->tenant->requireOrganization())
                        ->where(fn ($c) => $c->where('name', 'ilike', $term)->orWhere('phone', 'ilike', $term)->orWhere('code', 'ilike', $term))));
            })
            ->orderByDesc('created_at')
            ->paginate((int) $request->query('per_page', 25));

        $summaries = collect($this->presenter->summaries($page->getCollection(), $today))->keyBy('id');

        return ApiResponse::paginated($page, fn (Layaway $l) => new JsonResource($summaries[$l->id]), ['today' => $today]);
    }

    /**
     * One layaway with its lines and money
     */
    public function show(Request $request, Layaway $layaway): JsonResponse
    {
        $this->assertReader($request);
        $this->assertVisible($request, $layaway);

        return ApiResponse::success($this->presenter->document($layaway, $this->today()));
    }

    /**
     * Lay the till's cart away for a customer (`Idempotency-Key`)
     */
    public function store(CreateLayawayRequest $request, CreateLayaway $create): JsonResponse
    {
        $layaway = $create($this->user($request), $request->validated());

        return ApiResponse::created($this->presenter->document($layaway->fresh(['lines', 'payments']), $this->today()));
    }

    /**
     * Take a further deposit (`Idempotency-Key`)
     */
    public function deposit(TendersRequest $request, Layaway $layaway, AddLayawayDeposit $add): JsonResponse
    {
        $this->assertVisible($request, $layaway);
        $layaway = $add($this->user($request), $layaway, array_values($request->validated()['payments']));

        return ApiResponse::success($this->presenter->document($layaway->fresh(['lines', 'payments']), $this->today()));
    }

    /**
     * Collect: pay the balance and make the sale (`Idempotency-Key`)
     */
    public function complete(TendersRequest $request, Layaway $layaway, CompleteLayaway $complete, SalePresenter $sales): JsonResponse
    {
        $this->assertVisible($request, $layaway);
        $data = $request->validated();
        $sale = $complete($this->user($request), $layaway, array_values($data['payments'] ?? []), $data['sold_by_user_id'] ?? null);

        return ApiResponse::created([
            'layaway' => $this->presenter->document($layaway->fresh(['lines', 'payments']), $this->today()),
            'sale' => $sales->document($sale, false),
        ]);
    }

    /**
     * Cancel: goods back, deposits refunded less the forfeit (`Idempotency-Key`)
     */
    public function cancel(CancelLayawayRequest $request, Layaway $layaway, CancelLayaway $cancel): JsonResponse
    {
        $this->assertVisible($request, $layaway);
        $layaway = $cancel($this->user($request), $layaway, $request->validated());

        return ApiResponse::success($this->presenter->document($layaway->fresh(['lines', 'payments']), $this->today()));
    }

    private function scope(Builder $query, TenantUser $user): void
    {
        $accessible = $user->accessibleBranchIds();
        if ($accessible !== null) {
            $query->whereIn('branch_id', $accessible);
        }
    }

    private function assertVisible(Request $request, Layaway $layaway): void
    {
        if (! $this->user($request)->canAccessBranch($layaway->branch_id)) {
            throw new NotFoundHttpException;
        }
    }

    private function assertReader(Request $request): void
    {
        if (! Gate::forUser($request->user())->any(['pos.sell', 'sales.view'])) {
            throw new AccessDeniedHttpException('This action is unauthorized.');
        }
    }

    private function today(): string
    {
        return $this->presenter->today($this->organizations->summary($this->tenant->requireOrganization())['timezone'] ?? null);
    }

    /**
     * @return array<string, mixed>
     */
    private function presentSettings(LayawaySettings $settings): array
    {
        return array_intersect_key($settings->toArray(), array_flip(self::SETTINGS));
    }

    private function user(Request $request): TenantUser
    {
        /** @var TenantUser */
        return $request->user();
    }
}
