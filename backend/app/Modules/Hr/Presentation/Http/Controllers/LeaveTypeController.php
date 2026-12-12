<?php

namespace App\Modules\Hr\Presentation\Http\Controllers;

use App\Modules\Hr\Application\Services\HrSettings;
use App\Modules\Hr\Infrastructure\Models\LeaveType;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Support\Changes;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Shared\Infrastructure\Persistence\ReferentialIntegrity;
use App\Modules\Shared\Infrastructure\Validation\TenantUnique;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;

/**
 * Leave types (the defaults are seeded with the HR settings on first use). Listed for anyone who
 * requests, approves or manages leave; changed with `hr.manage`. Delete only when unused.
 */
class LeaveTypeController
{
    private const AUDITED = ['name', 'code', 'paid', 'days_per_year', 'accrual', 'carry_forward_max', 'requires_document', 'is_active'];

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly HrSettings $settings,
        private readonly AuditTrail $audit,
    ) {}

    /** hr.view, leave.request or leave.approve — or hr.manage, who keeps the list (AC0). */
    public function index(Request $request): JsonResponse
    {
        if (! Gate::forUser($request->user())->any(['hr.view', 'leave.request', 'leave.approve', 'hr.manage'])) {
            throw new AuthorizationException('This action is unauthorized.');
        }
        $this->settings->get($this->tenant->requireOrganization());

        return ApiResponse::success(LeaveType::query()->orderBy('name')->get()->map(fn (LeaveType $t) => $this->present($t))->all());
    }

    public function store(Request $request): JsonResponse
    {
        $this->settings->get($this->tenant->requireOrganization());

        return ApiResponse::created($this->present($this->save(new LeaveType, $this->validated($request, null))));
    }

    public function update(Request $request, LeaveType $leaveType): JsonResponse
    {
        return ApiResponse::success($this->present($this->save($leaveType, $this->validated($request, $leaveType))));
    }

    public function destroy(LeaveType $leaveType): JsonResponse
    {
        DB::transaction(function () use ($leaveType) {
            ReferentialIntegrity::deleteOrFail($leaveType, 'leave type');
            $this->audit->record('leave_type.deleted', $leaveType, old: $leaveType->only(['name', 'code']));
        });

        return ApiResponse::noContent();
    }

    /**
     * @return array<string, mixed>
     */
    private function validated(Request $request, ?LeaveType $type): array
    {
        $required = $type === null ? 'required' : 'sometimes';

        return $request->validate([
            'name' => [$required, 'string', 'max:100', new TenantUnique('leave_types', 'name', $type?->id)],
            'code' => [$required, 'string', 'max:20', 'regex:/^[A-Za-z0-9_-]+$/', new TenantUnique('leave_types', 'code', $type?->id)],
            'paid' => ['sometimes', 'boolean'],
            'days_per_year' => ['sometimes', 'nullable', 'decimal:0,1', 'min:0', 'max:366'],
            'accrual' => ['sometimes', Rule::in(['fixed', 'earned'])],
            'carry_forward_max' => ['sometimes', 'nullable', 'decimal:0,1', 'min:0', 'max:366'],
            'requires_document' => ['sometimes', 'boolean'],
            'is_active' => ['sometimes', 'boolean'],
        ]);
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function save(LeaveType $type, array $data): LeaveType
    {
        return DB::transaction(function () use ($type, $data) {
            $creating = ! $type->exists;
            $before = $creating ? [] : $type->only(self::AUDITED);
            foreach (['name', 'code'] as $key) {
                if (isset($data[$key])) {
                    $data[$key] = trim($data[$key]);
                }
            }
            $type->fill($data)->save();
            [$old, $new] = Changes::between($before, $type->only(self::AUDITED));
            if ($creating || $new !== []) {
                $this->audit->record($creating ? 'leave_type.created' : 'leave_type.updated', $type, $old, $new);
            }

            return $type;
        });
    }

    /**
     * @return array<string, mixed>
     */
    private function present(LeaveType $type): array
    {
        return ['id' => $type->id] + $type->only(self::AUDITED);
    }
}
