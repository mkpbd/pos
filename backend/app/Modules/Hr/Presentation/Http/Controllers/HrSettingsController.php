<?php

namespace App\Modules\Hr\Presentation\Http\Controllers;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Hr\Application\Services\HrSettings;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * HR settings: weekly off days (ISO weekdays, 1 = Monday … 7 = Sunday), work start time, working
 * hours per day, late grace, half-day threshold, earned leave rate; per-branch weekly off days.
 */
class HrSettingsController
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly HrSettings $settings,
        private readonly BranchDirectory $branches,
    ) {}

    /**
     * HR settings
     *
     * hr.view or payroll.view — or hr.manage / payroll.manage, whose saves answer with the same
     * settings (AC0); the payroll settings (HrSettings::PAYROLL_KEYS) only with payroll.view.
     */
    public function show(Request $request): JsonResponse
    {
        if (! Gate::forUser($request->user())->any(['hr.view', 'payroll.view', 'hr.manage', 'payroll.manage'])) {
            throw new AuthorizationException('This action is unauthorized.');
        }

        return ApiResponse::success($this->payload($request));
    }

    /**
     * Update HR settings
     *
     * The HR fields need hr.manage, the payroll fields (HrSettings::PAYROLL_KEYS) payroll.manage (403 otherwise).
     */
    public function update(Request $request): JsonResponse
    {
        $user = $request->user();
        $sent = array_keys($request->all());
        $payroll = array_intersect($sent, HrSettings::PAYROLL_KEYS);
        if ($payroll !== [] && ! $user->can('payroll.manage')) {
            throw new AuthorizationException('Changing the payroll settings needs the payroll.manage permission.');
        }
        if (($payroll === [] || array_diff($sent, HrSettings::PAYROLL_KEYS) !== []) && ! $user->can('hr.manage')) {
            throw new AuthorizationException('This action is unauthorized.');
        }
        $data = $request->validate([
            'weekly_off_days' => ['sometimes', 'array', 'max:6'],
            'weekly_off_days.*' => ['integer', 'between:1,7'],
            'work_starts_at' => ['sometimes', 'date_format:H:i'],
            'work_hours_per_day' => ['sometimes', 'decimal:0,2', 'gt:0', 'max:24'],
            'late_after_minutes' => ['sometimes', 'integer', 'between:0,600'],
            'half_day_after_minutes' => ['sometimes', 'integer', 'between:0,1440'],
            'earned_leave_days_per' => ['sometimes', 'integer', 'between:1,366'],
            // HR2 payroll.
            'absence_basis' => ['sometimes', Rule::in(['gross', 'basic'])],
            'half_day_counts' => ['sometimes', 'decimal:0,2', 'between:0,1'],
            'late_days_per_absence' => ['sometimes', 'integer', 'between:0,31'],
            'unmarked_as' => ['sometimes', Rule::in(['present', 'absent'])],
            'overtime_multiplier' => ['sometimes', 'decimal:0,2', 'gt:0', 'max:10'],
            'overtime_hours_basis' => ['sometimes', 'integer', 'between:1,744'],
            'pf_employee_percent' => ['sometimes', 'decimal:0,2', 'between:0,100'],
            'pf_employer_percent' => ['sometimes', 'decimal:0,2', 'between:0,100'],
            'round_net_to' => ['sometimes', Rule::in(['1', '0.01'])],
            'festival_bonus_percent' => ['sometimes', 'decimal:0,2', 'between:0,1000'],
            'festival_bonus_min_service_months' => ['sometimes', 'integer', 'between:0,120'],
            'festival_bonus_prorate' => ['sometimes', 'boolean'],
            'payroll_second_approver' => ['sometimes', 'boolean'],
        ]);
        foreach (['festival_bonus_prorate', 'payroll_second_approver'] as $key) {
            if (isset($data[$key])) {
                $data[$key] = filter_var($data[$key], FILTER_VALIDATE_BOOLEAN);
            }
        }
        if (isset($data['round_net_to'])) {
            $data['round_net_to'] = (string) $data['round_net_to'];
        }
        $this->settings->update($this->tenant->requireOrganization(), $data);

        return ApiResponse::success($this->payload($request));
    }

    /**
     * Branch weekly off days
     *
     * `{weekly_off_days: [..] | null}` — NULL follows the organization.
     */
    public function updateBranch(Request $request, string $branchId): JsonResponse
    {
        $org = $this->tenant->requireOrganization();
        if (! $this->branches->isActiveBranchOf($branchId, $org) || ! $request->user()->canAccessBranch($branchId)) {
            throw new NotFoundHttpException;
        }
        $data = $request->validate([
            'weekly_off_days' => ['present', 'nullable', 'array', 'max:6'],
            'weekly_off_days.*' => ['integer', 'between:1,7'],
        ]);
        $this->settings->overrideBranch($org, $branchId, $data['weekly_off_days']);

        return ApiResponse::success($this->payload($request));
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(Request $request): array
    {
        $org = $this->tenant->requireOrganization();
        $overrides = $this->settings->branchOverrides($org);
        $settings = $this->settings->get($org);
        if (! $request->user()->can('payroll.view')) {
            $settings = array_diff_key($settings, array_flip(HrSettings::PAYROLL_KEYS));
        }

        return $settings + [
            'branches' => array_map(fn (array $b) => [
                'id' => $b['id'],
                'name' => $b['name'],
                'weekly_off_days' => $overrides[$b['id']] ?? null,
            ], $this->branches->summaries($org)),
        ];
    }
}
