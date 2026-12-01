<?php

namespace App\Modules\Hr;

use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\EmployeeAdvance;
use App\Modules\Hr\Infrastructure\Models\Holiday;
use App\Modules\Hr\Infrastructure\Models\LeaveRequest;
use App\Modules\Hr\Infrastructure\Models\LeaveType;
use App\Modules\Hr\Infrastructure\Models\PayrollRun;
use App\Modules\Shared\Infrastructure\Providers\ModuleServiceProvider;
use Illuminate\Support\Facades\Route;

/**
 * HR1: staff records (optionally linked to sign-in users), departments / designations, HR
 * settings, the holiday calendar, daily attendance (sheet and till-PIN clock in / out), leave
 * types, requests, approvals and balances. HR2: salary structures, payroll runs (prepare → approve →
 * pay, posted to the books), advances / loans, payslips; it reads `Application\Queries\AttendanceSummary`.
 */
class HrServiceProvider extends ModuleServiceProvider
{
    public function boot(): void
    {
        Route::model('employee', Employee::class);
        Route::model('holiday', Holiday::class);
        Route::model('leaveType', LeaveType::class);
        Route::model('leaveRequest', LeaveRequest::class);
        Route::model('payrollRun', PayrollRun::class);
        Route::model('advance', EmployeeAdvance::class);

        parent::boot();
    }

    protected function permissions(): array
    {
        return [
            'hr.view' => 'View employees (no salary), departments, designations, holidays and HR settings',
            'hr.manage' => 'Create and edit employees, departments, designations, holidays, leave types and HR settings',
            'attendance.view' => 'View attendance sheets and month summaries of accessible branches',
            'attendance.manage' => 'Mark and correct attendance, approve overtime, clock staff in / out with their PIN',
            'leave.request' => 'Request leave for yourself (when linked to an employee)',
            'leave.approve' => 'Approve, reject and cancel leave requests; request leave for staff',
            'payroll.view' => 'View salaries, payroll runs, payslips and advances',
            'payroll.manage' => 'Manage salaries, prepare and edit payroll runs, give advances (with payroll.pay)',
            'payroll.approve' => 'Approve payroll runs (posts them to the books) and cancel approved ones',
            'payroll.pay' => 'Record salary payments, download bank / bKash advice, pay out advances (with payroll.manage)',
        ];
    }
}
