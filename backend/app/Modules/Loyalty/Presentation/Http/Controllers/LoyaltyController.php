<?php

namespace App\Modules\Loyalty\Presentation\Http\Controllers;

use App\Modules\Customers\Application\Contracts\CustomerDirectory;
use App\Modules\Loyalty\Application\Services\LoyaltyProfile;
use App\Modules\Loyalty\Application\Services\PointsLedger;
use App\Modules\Loyalty\Infrastructure\Models\LoyaltyAccount;
use App\Modules\Loyalty\Infrastructure\Models\LoyaltySettings;
use App\Modules\Loyalty\Infrastructure\Models\LoyaltyTier;
use App\Modules\Loyalty\Infrastructure\Models\LoyaltyTransaction;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Support\Changes;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Loyalty program settings, customer point balances and history, manual adjustments.
 */
class LoyaltyController
{
    private const SETTINGS = ['is_enabled', 'spend_amount', 'points_per_spend', 'point_value', 'min_redeem_points', 'expiry_months', 'birthday_points'];

    public const MAX_TIERS = 5;

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly CustomerDirectory $customers,
        private readonly AuditTrail $audit,
        private readonly LoyaltyProfile $profile,
    ) {}

    /**
     * Program settings
     *
     * Readable by anyone who sells or looks after customers (the till needs the point value).
     */
    public function settings(Request $request): JsonResponse
    {
        $this->authorizeRead($request);

        return ApiResponse::success($this->presentSettings(LoyaltySettings::query()->first() ?? new LoyaltySettings));
    }

    /**
     * Update program settings
     *
     * `{is_enabled, spend_amount, points_per_spend, point_value, min_redeem_points, expiry_months,
     * birthday_points, tiers}`. Earning and redemption use the new values from now on; points already
     * booked keep their value. LOY2: `tiers` (≤ 5 of `{name, min_points, bonus_percent}`, sent whole)
     * replace the tier list; `expiry_months` null = points never expire; `birthday_points` 0 = off.
     */
    public function updateSettings(Request $request): JsonResponse
    {
        $data = $request->validate([
            'is_enabled' => ['sometimes', 'boolean'],
            'spend_amount' => ['sometimes', 'decimal:0,2', 'gt:0', 'max:99999999'],
            'points_per_spend' => ['sometimes', 'integer', 'min:1', 'max:100000'],
            'point_value' => ['sometimes', 'decimal:0,2', 'gt:0', 'max:99999999'],
            'min_redeem_points' => ['sometimes', 'integer', 'min:0', 'max:100000000'],
            'expiry_months' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:120'],
            'birthday_points' => ['sometimes', 'integer', 'min:0', 'max:1000000'],
            'tiers' => ['sometimes', 'array', 'max:'.self::MAX_TIERS],
            'tiers.*.name' => ['required', 'string', 'max:40', 'distinct:ignore_case'],
            'tiers.*.min_points' => ['required', 'integer', 'min:0', 'max:1000000000', 'distinct'],
            'tiers.*.bonus_percent' => ['required', 'integer', 'min:0', 'max:500'],
        ]);
        $tiers = $data['tiers'] ?? null;
        unset($data['tiers']);

        $settings = DB::transaction(function () use ($data, $tiers, $request) {
            $settings = LoyaltySettings::query()->lockForUpdate()->first() ?? new LoyaltySettings(['organization_id' => $this->tenant->requireOrganization()]);
            $before = $settings->exists ? $settings->only(self::SETTINGS) + ['tiers' => $this->tierRows()] : [];
            $settings->fill($data + ['updated_by' => $request->user()->getAuthIdentifier()])->save();
            if ($tiers !== null) {
                LoyaltyTier::query()->delete();
                foreach ($tiers as $tier) {
                    LoyaltyTier::query()->create(['organization_id' => $settings->organization_id, 'name' => trim($tier['name']), 'min_points' => (int) $tier['min_points'], 'bonus_percent' => (int) $tier['bonus_percent']]);
                }
            }
            [$old, $new] = Changes::between($before, $settings->only(self::SETTINGS) + ['tiers' => $this->tierRows()]);
            if ($new !== []) {
                $this->audit->record('loyalty.settings_updated', $settings, $old, $new);
            }

            return $settings;
        });

        return ApiResponse::success($this->presentSettings($settings));
    }

    /**
     * Point balances
     *
     * `customer_ids[]` (max 100) → `{customer_id: points}`.
     */
    public function balances(Request $request): JsonResponse
    {
        $this->authorizeRead($request);
        $data = $request->validate(['customer_ids' => ['required', 'array', 'max:100'], 'customer_ids.*' => ['uuid']]);
        $ids = array_values(array_unique($data['customer_ids']));
        $balances = LoyaltyAccount::query()->whereIn('customer_id', $ids)->pluck('balance', 'customer_id');

        return ApiResponse::success((object) array_map(fn (string $id) => (int) ($balances[$id] ?? 0), array_combine($ids, $ids)));
    }

    /**
     * Customer points
     *
     * Balance, lifetime totals and the latest 100 transactions.
     */
    public function customer(Request $request, string $customerId): JsonResponse
    {
        $this->authorizeRead($request);
        $customer = $this->customers->find($customerId, $this->tenant->requireOrganization()) ?? throw new NotFoundHttpException;
        $account = LoyaltyAccount::query()->where('customer_id', $customerId)->first();
        $summary = $this->profile->summary($customerId);

        return ApiResponse::success([
            'customer' => ['id' => $customer['id'], 'code' => $customer['code'], 'name' => $customer['name']],
            'balance' => $account->balance ?? 0,
            'lifetime_earned' => $account->lifetime_earned ?? 0,
            'lifetime_redeemed' => $account->lifetime_redeemed ?? 0,
            // LOY2: tier, the next tier and points about to expire (null while the program is off).
            'tier' => $summary['tier'] ?? null,
            'next_tier' => $summary['next_tier'] ?? null,
            'expiring' => $summary['expiring'] ?? null,
            'transactions' => LoyaltyTransaction::query()->where('customer_id', $customerId)->latest('created_at')->limit(100)->get()
                ->map(fn (LoyaltyTransaction $t) => [
                    'id' => $t->id,
                    'type' => $t->type,
                    'points' => $t->points,
                    'balance_after' => $t->balance_after,
                    'value' => $t->value,
                    'source_type' => $t->source_type,
                    'source_id' => $t->source_id,
                    'source_number' => $t->source_number,
                    'notes' => $t->notes,
                    'created_at' => $t->created_at->toIso8601String(),
                ])->all(),
        ]);
    }

    /**
     * Adjust points
     *
     * `{points (signed, non-zero), notes}` — goodwill credits or corrections. CUSTOMER_MERGED for a
     * duplicate that was merged into another customer.
     */
    public function adjust(Request $request, string $customerId, PointsLedger $ledger): JsonResponse
    {
        $data = $request->validate([
            'points' => ['required', 'integer', 'not_in:0', 'min:-10000000', 'max:10000000'],
            'notes' => ['required', 'string', 'max:255'],
        ]);
        $customer = $this->customers->find($customerId, $this->tenant->requireOrganization()) ?? throw new NotFoundHttpException;
        if ($customer['merged']) {
            throw new BusinessRuleViolation('CUSTOMER_MERGED', "{$customer['code']} was already merged into another customer.");
        }

        $transaction = DB::transaction(function () use ($ledger, $customer, $data) {
            $transaction = $ledger->post($customer['id'], (int) $data['points'], ['type' => 'adjustment', 'source_type' => 'manual', 'notes' => trim($data['notes'])]);
            $this->audit->record('loyalty.adjusted', $transaction, new: ['customer' => $customer['code'], 'points' => (int) $data['points'], 'notes' => trim($data['notes'])]);

            return $transaction;
        });

        return ApiResponse::created(['points' => $transaction->points, 'balance' => $transaction->balance_after]);
    }

    private function authorizeRead(Request $request): void
    {
        if (! Gate::forUser($request->user())->any(['loyalty.view', 'loyalty.manage', 'customers.view', 'pos.sell'])) {
            throw new AccessDeniedHttpException;
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function presentSettings(LoyaltySettings $settings): array
    {
        return [
            'is_enabled' => $settings->is_enabled,
            'spend_amount' => $settings->spend_amount,
            'points_per_spend' => $settings->points_per_spend,
            'point_value' => $settings->point_value,
            'min_redeem_points' => $settings->min_redeem_points,
            'expiry_months' => $settings->expiry_months,
            'birthday_points' => $settings->birthday_points,
            'tiers' => $this->tierRows(),
        ];
    }

    /**
     * @return list<array{name: string, min_points: int, bonus_percent: int}>
     */
    private function tierRows(): array
    {
        return $this->profile->tiers()->map(fn (LoyaltyTier $t) => ['name' => $t->name, 'min_points' => $t->min_points, 'bonus_percent' => $t->bonus_percent])->values()->all();
    }
}
