<?php

namespace App\Modules\Hr\Presentation\Http\Controllers;

use App\Modules\Hr\Infrastructure\Documents\PayrollDocuments;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\PayrollLine;
use App\Modules\Hr\Infrastructure\Models\PayrollRun;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * HR2 §6b self-service: the signed-in user's own payslips (lines of approved / paid runs of the
 * employee linked to them). Anyone else's line answers 404.
 */
class MyPayslipController
{
    /**
     * My payslips
     *
     * `[{line_id, run: {id, number, kind, period, festival_name, status}, net_pay, paid_amount, payslip_url}]`, newest first;
     * empty when the user is not linked to an employee.
     */
    public function index(Request $request): JsonResponse
    {
        $employee = $this->employee($request);
        if ($employee === null) {
            return ApiResponse::success([]);
        }
        $lines = PayrollLine::query()->join('payroll_runs as r', 'r.id', '=', 'payroll_lines.payroll_run_id')
            ->where('payroll_lines.employee_id', $employee->id)->whereIn('r.status', ['approved', 'paid'])
            ->orderByDesc('r.period')->orderByDesc('r.approved_at')
            ->get(['payroll_lines.id', 'payroll_lines.net_pay', 'payroll_lines.paid_amount', 'r.id as run_id', 'r.number', 'r.kind', 'r.period', 'r.festival_name', 'r.status as run_status']);

        return ApiResponse::success($lines->map(fn (PayrollLine $l) => [
            'line_id' => $l->id,
            'run' => ['id' => $l->getAttribute('run_id'), 'number' => $l->getAttribute('number'), 'kind' => $l->getAttribute('kind'), 'period' => $l->getAttribute('period'), 'festival_name' => $l->getAttribute('festival_name'), 'status' => $l->getAttribute('run_status')],
            'net_pay' => $l->net_pay,
            'paid_amount' => $l->paid_amount,
            'payslip_url' => '/api/v1/hr/me/payslips/'.$l->id,
        ])->values()->all());
    }

    public function show(Request $request, string $lineId, PayrollDocuments $documents): Response
    {
        $employee = $this->employee($request);
        $line = $employee === null ? null : PayrollLine::query()->whereKey($lineId)->where('employee_id', $employee->id)->first();
        $run = $line === null ? null : PayrollRun::query()->whereKey($line->payroll_run_id)->whereIn('status', ['approved', 'paid'])->first();
        if ($line === null || $run === null) {
            throw new NotFoundHttpException;
        }

        return response($documents->payslip($run, $line), 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => 'inline; filename="'.PayrollDocuments::filename($run, $line).'"',
            'Cache-Control' => 'no-store, private',
        ]);
    }

    private function employee(Request $request): ?Employee
    {
        return Employee::query()->where('user_id', (string) $request->user()->getAuthIdentifier())->first();
    }
}
