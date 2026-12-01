<?php

namespace App\Modules\Hr\Presentation\Http\Controllers;

use App\Modules\Hr\Infrastructure\Models\Department;
use App\Modules\Hr\Infrastructure\Models\Designation;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Shared\Infrastructure\Persistence\ReferentialIntegrity;
use App\Modules\Shared\Infrastructure\Validation\TenantUnique;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Departments and designations (`kind` route default): names unique per organization; delete
 * only when no employee uses it (422 `IN_USE`).
 */
class OrgUnitController
{
    private const MODELS = ['departments' => Department::class, 'designations' => Designation::class];

    public function __construct(private readonly AuditTrail $audit) {}

    public function index(string $kind): JsonResponse
    {
        $column = rtrim($kind, 's').'_id';
        $counts = Employee::query()->whereIn('status', ['active', 'on_leave'])->whereNotNull($column)
            ->groupBy($column)->selectRaw("{$column} AS id, COUNT(*) AS n")->toBase()->pluck('n', 'id');

        return ApiResponse::success(self::MODELS[$kind]::query()->orderBy('name')->get()
            ->map(fn (Model $unit) => ['id' => $unit->getKey(), 'name' => $unit->getAttribute('name'), 'employees' => (int) ($counts[$unit->getKey()] ?? 0)])->all());
    }

    public function store(Request $request, string $kind): JsonResponse
    {
        $data = $request->validate(['name' => ['required', 'string', 'max:100', new TenantUnique($kind, 'name')]]);
        $unit = DB::transaction(function () use ($kind, $data) {
            $unit = self::MODELS[$kind]::query()->create(['name' => trim($data['name'])]);
            $this->audit->record(rtrim($kind, 's').'.created', $unit, new: ['name' => $unit->getAttribute('name')]);

            return $unit;
        });

        return ApiResponse::created(['id' => $unit->getKey(), 'name' => $unit->getAttribute('name')]);
    }

    /**
     * Route parameters come before the `kind` route default.
     */
    public function update(Request $request, string $id, string $kind): JsonResponse
    {
        $unit = self::MODELS[$kind]::query()->findOrFail($id);
        $data = $request->validate(['name' => ['required', 'string', 'max:100', new TenantUnique($kind, 'name', $unit->getKey())]]);
        DB::transaction(function () use ($kind, $unit, $data) {
            $old = $unit->getAttribute('name');
            $unit->fill(['name' => trim($data['name'])])->save();
            if ($old !== $unit->getAttribute('name')) {
                $this->audit->record(rtrim($kind, 's').'.updated', $unit, ['name' => $old], ['name' => $unit->getAttribute('name')]);
            }
        });

        return ApiResponse::success(['id' => $unit->getKey(), 'name' => $unit->getAttribute('name')]);
    }

    public function destroy(string $id, string $kind): JsonResponse
    {
        $unit = self::MODELS[$kind]::query()->findOrFail($id);
        DB::transaction(function () use ($kind, $unit) {
            ReferentialIntegrity::deleteOrFail($unit, rtrim($kind, 's'));
            $this->audit->record(rtrim($kind, 's').'.deleted', $unit, old: ['name' => $unit->getAttribute('name')]);
        });

        return ApiResponse::noContent();
    }
}
