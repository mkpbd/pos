<?php

namespace App\Modules\Hr\Presentation\Http\Controllers;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Hr\Infrastructure\Models\Holiday;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * The holiday calendar: holidays of every branch (`branch_id` NULL) or of one branch, one per
 * branch and date. Bulk add takes a year's list; dates already in the calendar are skipped.
 */
class HolidayController
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly BranchDirectory $branches,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * Holidays
     *
     * `year` (default all), `branch_id` (that branch's holidays plus those of every branch).
     */
    public function index(Request $request): JsonResponse
    {
        $request->validate(['year' => ['sometimes', 'integer', 'between:2000,2100'], 'branch_id' => ['sometimes', 'uuid']]);

        return ApiResponse::success(Holiday::query()
            ->when($request->query('year'), fn (Builder $q, $y) => $q->whereBetween('date', ["{$y}-01-01", "{$y}-12-31"]))
            ->when($request->query('branch_id'), fn (Builder $q, string $b) => $q->where(fn (Builder $w) => $w->whereNull('branch_id')->orWhere('branch_id', $b)))
            ->orderBy('date')->orderBy('name')->get()
            ->map(fn (Holiday $h) => $this->present($h))->all());
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate($this->rules(''));
        $holiday = DB::transaction(fn () => $this->create($request->user(), $data, true));

        return ApiResponse::created($this->present($holiday));
    }

    /**
     * Add many holidays
     *
     * `{holidays: [{date, name, branch_id?}]}` (up to 100). Returns `{created, skipped}`.
     */
    public function bulk(Request $request): JsonResponse
    {
        $data = $request->validate(['holidays' => ['required', 'array', 'min:1', 'max:100']] + $this->rules('holidays.*.'));
        $created = DB::transaction(function () use ($request, $data) {
            $created = [];
            foreach ($data['holidays'] as $row) {
                if ($holiday = $this->create($request->user(), $row, false)) {
                    $created[] = $holiday;
                }
            }

            return $created;
        });

        return ApiResponse::created([
            'created' => array_map(fn (Holiday $h) => $this->present($h), $created),
            'skipped' => count($data['holidays']) - count($created),
        ]);
    }

    public function update(Request $request, Holiday $holiday): JsonResponse
    {
        $this->assertVisible($request, $holiday);
        $data = $request->validate(['name' => ['required', 'string', 'max:150']]);
        DB::transaction(function () use ($holiday, $data) {
            $old = $holiday->name;
            $holiday->fill(['name' => trim($data['name'])])->save();
            $this->audit->record('holiday.updated', $holiday, ['name' => $old], ['name' => $holiday->name]);
        });

        return ApiResponse::success($this->present($holiday));
    }

    public function destroy(Request $request, Holiday $holiday): JsonResponse
    {
        $this->assertVisible($request, $holiday);
        DB::transaction(function () use ($holiday) {
            $holiday->delete();
            $this->audit->record('holiday.deleted', $holiday, old: ['date' => $holiday->date->toDateString(), 'name' => $holiday->name, 'branch_id' => $holiday->branch_id]);
        });

        return ApiResponse::noContent();
    }

    private function assertVisible(Request $request, Holiday $holiday): void
    {
        if ($holiday->branch_id !== null && ! $request->user()->canAccessBranch($holiday->branch_id)) {
            throw new NotFoundHttpException;
        }
    }

    /**
     * @return array<string, list<string>>
     */
    private function rules(string $prefix): array
    {
        return [
            $prefix.'date' => ['required', 'date_format:Y-m-d'],
            $prefix.'name' => ['required', 'string', 'max:150'],
            $prefix.'branch_id' => ['sometimes', 'nullable', 'uuid'],
        ];
    }

    /**
     * @param  array{date: string, name: string, branch_id?: ?string}  $data
     */
    private function create(TenantUser $actor, array $data, bool $strict): ?Holiday
    {
        $branchId = $data['branch_id'] ?? null;
        if ($branchId !== null && (! $this->branches->isActiveBranchOf($branchId, $this->tenant->requireOrganization()) || ! $actor->canAccessBranch($branchId))) {
            throw ValidationException::withMessages(['branch_id' => ['The selected branch does not exist.']]);
        }
        $exists = Holiday::query()->where('date', $data['date'])->where(fn (Builder $q) => $branchId === null ? $q->whereNull('branch_id') : $q->where('branch_id', $branchId))->exists();
        if ($exists) {
            if ($strict) {
                throw ValidationException::withMessages(['date' => ['There already is a holiday on this date.']]);
            }

            return null;
        }
        $holiday = Holiday::query()->create(['date' => $data['date'], 'name' => trim($data['name']), 'branch_id' => $branchId]);
        $this->audit->record('holiday.created', $holiday, new: ['date' => $data['date'], 'name' => $holiday->name, 'branch_id' => $branchId]);

        return $holiday;
    }

    /**
     * @return array<string, mixed>
     */
    private function present(Holiday $holiday): array
    {
        return ['id' => $holiday->id, 'date' => $holiday->date->toDateString(), 'name' => $holiday->name, 'branch_id' => $holiday->branch_id];
    }
}
