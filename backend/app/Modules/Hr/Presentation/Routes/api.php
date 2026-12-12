<?php

use App\Modules\Hr\Presentation\Http\Controllers\AdvanceController;
use App\Modules\Hr\Presentation\Http\Controllers\AttendanceController;
use App\Modules\Hr\Presentation\Http\Controllers\CommissionController;
use App\Modules\Hr\Presentation\Http\Controllers\EmployeeController;
use App\Modules\Hr\Presentation\Http\Controllers\HolidayController;
use App\Modules\Hr\Presentation\Http\Controllers\HrSettingsController;
use App\Modules\Hr\Presentation\Http\Controllers\LeaveRequestController;
use App\Modules\Hr\Presentation\Http\Controllers\LeaveTypeController;
use App\Modules\Hr\Presentation\Http\Controllers\MyPayslipController;
use App\Modules\Hr\Presentation\Http\Controllers\OrgUnitController;
use App\Modules\Hr\Presentation\Http\Controllers\PayrollRunController;
use App\Modules\Hr\Presentation\Http\Controllers\RosterController;
use App\Modules\Hr\Presentation\Http\Controllers\SalaryController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth:sanctum', 'tenant'])->prefix('hr')->group(function () {
    // HR2: hr.view / payroll.view (AC0: or hr.manage / payroll.manage, who change them) to read (payroll
    // settings only with payroll.view); hr.manage for the HR fields and payroll.manage for the payroll
    // fields to change (HrSettingsController).
    Route::get('settings', [HrSettingsController::class, 'show']);
    Route::put('settings', [HrSettingsController::class, 'update']);
    Route::put('settings/branches/{branchId}', [HrSettingsController::class, 'updateBranch'])->whereUuid('branchId')->middleware('can:hr.manage');

    foreach (['departments', 'designations'] as $kind) {
        Route::get($kind, [OrgUnitController::class, 'index'])->defaults('kind', $kind)->middleware('can:hr.view');
        Route::post($kind, [OrgUnitController::class, 'store'])->defaults('kind', $kind)->middleware('can:hr.manage');
        Route::put("{$kind}/{id}", [OrgUnitController::class, 'update'])->defaults('kind', $kind)->whereUuid('id')->middleware('can:hr.manage');
        Route::delete("{$kind}/{id}", [OrgUnitController::class, 'destroy'])->defaults('kind', $kind)->whereUuid('id')->middleware('can:hr.manage');
    }

    // hr.view, or payroll.manage to pick employees for salaries / advances (EmployeeController::index).
    Route::get('employees', [EmployeeController::class, 'index']);
    Route::post('employees', [EmployeeController::class, 'store'])->middleware('can:hr.manage');
    Route::get('employees/{employee}', [EmployeeController::class, 'show'])->whereUuid('employee')->middleware('can:hr.view');
    Route::patch('employees/{employee}', [EmployeeController::class, 'update'])->whereUuid('employee')->middleware('can:hr.manage');
    Route::post('employees/{employee}/leave-company', [EmployeeController::class, 'leaveCompany'])->whereUuid('employee')->middleware('can:hr.manage');
    // The employee themselves, or hr.view / leave.approve (EmployeeController::leaveBalances).
    Route::get('employees/{employee}/leave-balances', [EmployeeController::class, 'leaveBalances'])->whereUuid('employee');

    Route::get('holidays', [HolidayController::class, 'index'])->middleware('can:hr.view');
    Route::post('holidays', [HolidayController::class, 'store'])->middleware('can:hr.manage');
    Route::post('holidays/bulk', [HolidayController::class, 'bulk'])->middleware('can:hr.manage');
    Route::put('holidays/{holiday}', [HolidayController::class, 'update'])->whereUuid('holiday')->middleware('can:hr.manage');
    Route::delete('holidays/{holiday}', [HolidayController::class, 'destroy'])->whereUuid('holiday')->middleware('can:hr.manage');

    // HR3a duty roster: shifts (hr.view or attendance.view to read — RosterController::shifts), roster (attendance.*).
    Route::get('shifts', [RosterController::class, 'shifts']);
    Route::post('shifts', [RosterController::class, 'storeShift'])->middleware('can:hr.manage');
    Route::put('shifts/{shift}', [RosterController::class, 'updateShift'])->whereUuid('shift')->middleware('can:hr.manage');
    Route::delete('shifts/{shift}', [RosterController::class, 'destroyShift'])->whereUuid('shift')->middleware('can:hr.manage');
    Route::get('roster', [RosterController::class, 'index'])->middleware('can:attendance.view');
    Route::put('roster', [RosterController::class, 'save'])->middleware('can:attendance.manage');
    Route::post('roster/copy', [RosterController::class, 'copy'])->middleware('can:attendance.manage');
    Route::get('roster/print', [RosterController::class, 'print'])->middleware('can:attendance.view');
    // The signed-in user's own roster (their linked employee).
    Route::get('me/roster', [RosterController::class, 'mine']);

    // hr.view, leave.request, leave.approve or (AC0) hr.manage, who edits them (LeaveTypeController::index).
    Route::get('leave-types', [LeaveTypeController::class, 'index']);
    Route::post('leave-types', [LeaveTypeController::class, 'store'])->middleware('can:hr.manage');
    Route::put('leave-types/{leaveType}', [LeaveTypeController::class, 'update'])->whereUuid('leaveType')->middleware('can:hr.manage');
    Route::delete('leave-types/{leaveType}', [LeaveTypeController::class, 'destroy'])->whereUuid('leaveType')->middleware('can:hr.manage');

    // Own requests (leave.request) or managed ones (leave.approve / hr.view): checked in the controller / actions.
    Route::get('leave-requests', [LeaveRequestController::class, 'index']);
    Route::post('leave-requests', [LeaveRequestController::class, 'store']);
    Route::post('leave-requests/{leaveRequest}/approve', [LeaveRequestController::class, 'approve'])->whereUuid('leaveRequest')->middleware('can:leave.approve');
    Route::post('leave-requests/{leaveRequest}/reject', [LeaveRequestController::class, 'reject'])->whereUuid('leaveRequest')->middleware('can:leave.approve');
    Route::post('leave-requests/{leaveRequest}/cancel', [LeaveRequestController::class, 'cancel'])->whereUuid('leaveRequest');

    Route::get('attendance', [AttendanceController::class, 'index'])->middleware('can:attendance.view');
    Route::put('attendance', [AttendanceController::class, 'save'])->middleware('can:attendance.manage');
    Route::get('attendance/summary', [AttendanceController::class, 'summary'])->middleware('can:attendance.view');
    // HR3b: fingerprint device punches and the late / absence report.
    Route::post('attendance/import', [AttendanceController::class, 'import'])->middleware('can:attendance.manage');
    Route::get('reports/late-absence', [AttendanceController::class, 'lateAbsence'])->middleware('can:attendance.view');
    // The signed-in user's own linked employee; another employee needs attendance.manage + their PIN (ClockAttendance).
    Route::post('attendance/clock', [AttendanceController::class, 'clock'])->middleware('throttle:till-pin');
    Route::get('me', [AttendanceController::class, 'me']);

    Route::get('reports/attendance-sheet', [AttendanceController::class, 'monthSheet'])->middleware('can:attendance.view');
    Route::get('reports/leave-register', [LeaveRequestController::class, 'register'])->middleware('can:hr.view');

    // HR2 payroll.
    Route::get('employees/{employee}/salary', [SalaryController::class, 'show'])->whereUuid('employee')->middleware('can:payroll.view');
    Route::post('employees/{employee}/salary', [SalaryController::class, 'store'])->whereUuid('employee')->middleware('can:payroll.manage');

    Route::get('payroll-runs', [PayrollRunController::class, 'index'])->middleware('can:payroll.view');
    Route::post('payroll-runs', [PayrollRunController::class, 'store'])->middleware('can:payroll.manage');
    Route::get('payroll-runs/{payrollRun}', [PayrollRunController::class, 'show'])->whereUuid('payrollRun')->middleware('can:payroll.view');
    Route::patch('payroll-runs/{payrollRun}/lines/{lineId}', [PayrollRunController::class, 'updateLine'])->whereUuid(['payrollRun', 'lineId'])->middleware('can:payroll.manage');
    Route::post('payroll-runs/{payrollRun}/recalculate', [PayrollRunController::class, 'recalculate'])->whereUuid('payrollRun')->middleware('can:payroll.manage');
    Route::post('payroll-runs/{payrollRun}/approve', [PayrollRunController::class, 'approve'])->whereUuid('payrollRun')->middleware('can:payroll.approve');
    // A draft needs payroll.manage; an approved run payroll.approve too (DecidePayrollRun::cancel).
    Route::post('payroll-runs/{payrollRun}/cancel', [PayrollRunController::class, 'cancel'])->whereUuid('payrollRun')->middleware('can:payroll.manage');
    Route::post('payroll-runs/{payrollRun}/pay', [PayrollRunController::class, 'pay'])->whereUuid('payrollRun')->middleware(['can:payroll.pay', 'idempotent']);
    Route::get('payroll-runs/{payrollRun}/advice', [PayrollRunController::class, 'advice'])->whereUuid('payrollRun')->middleware('can:payroll.pay');
    Route::get('payroll-runs/{payrollRun}/salary-sheet', [PayrollRunController::class, 'salarySheet'])->whereUuid('payrollRun')->middleware('can:payroll.view');
    Route::get('payroll-runs/{payrollRun}/lines/{lineId}/payslip', [PayrollRunController::class, 'payslip'])->whereUuid(['payrollRun', 'lineId'])->middleware('can:payroll.view');

    // HR3c: the month's sales commission of the branch (what a salary run pays).
    Route::get('commission', [CommissionController::class, 'index'])->middleware('can:payroll.view');

    // Giving money for a recovery schedule: payroll.manage and payroll.pay together.
    Route::get('advances', [AdvanceController::class, 'index'])->middleware('can:payroll.view');
    Route::post('advances', [AdvanceController::class, 'store'])->middleware(['can:payroll.manage', 'can:payroll.pay', 'idempotent']);
    Route::get('advances/{advance}', [AdvanceController::class, 'show'])->whereUuid('advance')->middleware('can:payroll.view');
    Route::post('advances/{advance}/cancel', [AdvanceController::class, 'cancel'])->whereUuid('advance')->middleware(['can:payroll.manage', 'can:payroll.pay']);

    // The signed-in user's own payslips (their linked employee).
    Route::get('me/payslips', [MyPayslipController::class, 'index']);
    Route::get('me/payslips/{lineId}', [MyPayslipController::class, 'show'])->whereUuid('lineId');
});
