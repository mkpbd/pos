<?php

namespace App\Modules\Audit\Presentation\Http\Controllers;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\Audit\Presentation\Http\Exports\AuditLogsExport;
use App\Modules\Audit\Presentation\Http\Resources\AuditLogResource;
use App\Modules\Shared\Application\Contracts\DocumentLetterhead;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Http\Exports\ListExporter;
use App\Modules\Shared\Infrastructure\Http\Exports\RowSource;
use App\Modules\Shared\Infrastructure\Http\Queries\ListQuery;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Symfony\Component\HttpFoundation\Response;

class AuditLogController
{
    /**
     * Audit trail
     *
     * Filters: `action` (exact or prefix with `*`, e.g. `user.*`), `user_id`, `subject_type`,
     * `subject_id`, `from`/`to` (dates, inclusive; AP-01: the organization's days, not UTC days).
     */
    public function index(Request $request, ListExporter $exports, AuditLogsExport $export, DocumentLetterhead $letterhead, TenantContext $tenant): Response
    {
        $request->validate([
            'action' => ['sometimes', 'string', 'max:100', 'regex:/^[a-z_.]+\*?$/'],
            'user_id' => ['sometimes', 'uuid'],
            'subject_type' => ['sometimes', 'string', 'max:100'],
            'subject_id' => ['sometimes', 'uuid'],
            'from' => ['sometimes', 'date'],
            'to' => ['sometimes', 'date', 'after_or_equal:from'],
        ]);

        $timezone = $letterhead->forOrganization($tenant->requireOrganization())['timezone'] ?: (string) config('app.timezone');
        $day = fn (string $date) => CarbonImmutable::parse($date, $timezone)->startOfDay()->setTimezone((string) config('app.timezone'));

        $query = AuditLog::query()
            ->when($request->query('action'), function (Builder $q, string $action) {
                str_ends_with($action, '*')
                    ? $q->where('action', 'like', rtrim($action, '*').'%')
                    : $q->where('action', $action);
            })
            ->when($request->query('user_id'), fn (Builder $q, string $v) => $q->where('user_id', $v))
            ->when($request->query('subject_type'), fn (Builder $q, string $v) => $q->where('subject_type', $v))
            ->when($request->query('subject_id'), fn (Builder $q, string $v) => $q->where('subject_id', $v))
            ->when($request->query('from'), fn (Builder $q, string $v) => $q->where('created_at', '>=', $day($v)))
            ->when($request->query('to'), fn (Builder $q, string $v) => $q->where('created_at', '<', $day($v)->addDay()));

        ListQuery::apply($query, $request, sortable: ['created_at']);
        if ($format = ListExporter::requested($request)) {
            return $exports->download($request, $format, $export, RowSource::fromQuery($query, fn (Collection $logs) => $export->present($logs)));
        }

        return ApiResponse::paginated($query->paginate(ListQuery::perPage($request)), AuditLogResource::class);
    }
}
