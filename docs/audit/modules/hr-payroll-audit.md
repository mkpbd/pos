# Module audit 10: HR & Payroll

- **Date:** 2026-12-21 · branch `phase-8-ai` (HEAD `0fcffe1c`)
- **Status:** fix plan rows 1–2 **implemented** on 2026-12-21. See section 8.
- **Method:** I read the code, then ran a throw-away probe test on `pos_test` (not committed; output in `.claude/reports/audit-hr-probe.log`). HR-02 comes from reading the frontend code. I did not test in a real browser because Playwright is off unless requested.

## 1. Scope

| Layer | Files |
|---|---|
| Routes | `hr/*`: settings, org units, employees (CRUD, leave company, leave balances), holidays, shifts, roster, leave types, leave requests (request, approve, reject, cancel), attendance (sheet, summary, import, clock, late/absence, month sheet), salary structures, payroll runs (prepare, edit line, recalculate, approve, cancel, pay, advice, salary sheet, payslip), commission, advances, my payslips / my roster |
| Backend read | the 14 actions in `Hr/Application/Actions` (transactions, locks, rules); unique indexes in the HR and payroll migrations; `PayrollRunController`, `SalaryController`, `CommissionController` (`PayrollPresenter::assertVisible`); `EmployeeController` (masked NID / bank account, salary only with `payroll.view`); `MyPayslipController`; `DecideLeave`, `DecidePayrollRun`, `ManageAdvances`, `LeaveCompany` |
| Frontend read | `hr/pages/*` (employees, payroll runs, payroll run, advances, leave pages), `payroll-api.ts` |

## 2. What is already in good shape

- **Payroll runs** are unique per branch and period (`payroll_runs_salary_unique`, and per festival for bonuses). Approve, cancel and pay lock the run and check its status. Paying requires an `Idempotency-Key` (the page keeps it per payload). Approving refuses lines with blocking warnings. With `payroll_second_approver` on, the preparer cannot approve (`SELF_APPROVAL`, tested).
- **Advances** require a key to give. Cancelling locks the advance and is refused once anything has been recovered.
- **Leave requests** lock the employee and refuse overlaps (`LEAVE_OVERLAP`) and balance overruns (`LEAVE_BALANCE_EXCEEDED`); approval re-checks the balance under the lock. A user can only request their own leave unless they hold `leave.approve` (tested: a cashier asking for a colleague gets 403).
- **Branch scoping:** every payroll run, salary, commission, advance, employee, holiday, roster and leave endpoint checks the branch (404 or 403 outside the user's branches).
- **Sensitive data:** NID and bank account are masked to the last 4 digits unless allowed. Salary appears only with `payroll.view`. Payslips for self-service are limited to one's own lines in approved or paid runs and sent `no-store`.
- **Salary structures** are unique per employee and effective date. The attendance clock-in uses the till PIN with its rate limit.

## 3. Findings

### HR-01: Medium (control). A manager can approve their own leave

`DecideLeave::approve` checks `leave.approve` and branch access, but not who the leave is for. A Branch Manager (who holds `leave.approve`) or the Organization Admin can request leave for their own linked employee record and approve it at once.

**Evidence** (probe):

```
H1 manager own request=201 approve own=200 status=approved
H2 admin own request=201 approve own=200 status=approved
```

Purchasing already refuses self-approval (`SELF_APPROVAL_NOT_ALLOWED`, even for the Organization Admin), and payroll can (`payroll_second_approver`). Leave is the only approval step with no such check.

- **Fix (recommended):** refuse approving a leave request for the approver's own employee record, with 422 `SELF_APPROVAL` and a clear message ("Someone else must approve your own leave"). Exception: the **Organization Admin** may approve their own leave, because in a small shop nobody else can. Rejecting and cancelling stay as they are.
- **Frontend:** the leave list hides Approve on the user's own requests, and the existing error text is shown if the server refuses.
- **Files:** `Hr/Application/Actions/DecideLeave.php`, the leave tables component, a feature test, and the error text: `SELF_APPROVAL` is already translated ("You cannot approve something you prepared or entered yourself."), so no new code.

### HR-02: Low (UX). Employee and payroll-run lists forget their filters

| Page | State lost on back |
|---|---|
| Employees (`EmployeesPage`) | branch, department, designation, status, search, page |
| Payroll runs (`PayrollRunsPage`) | branch, period, kind, status, page |

Both link to a detail page, and coming back resets the filters (the employee list goes back to "active", all branches). The detail pages' back arrows go to the plain list.

- **Fix:** `useUrlFilters` with defaults left out of the URL, as in modules 5–9. The employee and payroll-run back arrows return to the filtered list (`useListState` / `useBackTo`).
- **Files:** `hr/pages/employees-page.tsx`, `payroll-runs-page.tsx`, `employee-page.tsx`, `payroll-run-page.tsx`, and tests.

## 4. Not issues (checked and ruled out)

- **A payroll run prepared, approved or paid twice:** unique index, row locks with status checks, and a required key for paying.
- **An advance given twice or cancelled after recovery:** key required; cancel refused once anything is recovered.
- **Overlapping leave or leave over balance through two quick requests:** the employee row is locked for both the request and the approval.
- **Seeing another branch's payroll or salaries:** `assertVisible` on every run, line, salary and commission endpoint.
- **Two people marking the same employee as left at once:** no row lock, but both write the same kind of change and each is audited. The effect is one extra audit row, so I propose no change.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | DB change |
|---|---|---|---|
| 1 | HR-01 | Refuse approving one's own leave (422 `SELF_APPROVAL`), except the Organization Admin; hide Approve on own requests. Tests. | None |
| 2 | HR-02 | Employees and payroll-run list filters in the URL; detail back arrows return to the filtered list. Tests. | None |

## 6. Baseline test results (executed 2026-12-21, before any change)

| Check | Result | Log |
|---|---|---|
| Backend HR tests (`pos_test`) | 36 passed (1177 assertions) | `.claude/reports/audit-hr-phpunit.log` |
| Vitest hr | 50 passed (6 files) | `.claude/reports/audit-hr-vitest.log` |
| Probe (throw-away, not committed) | 1 passed; output above | `.claude/reports/audit-hr-probe.log` |

Not run: Playwright (off by default). Not tried in a real browser.

## 7. Open items needing a decision

1. Row 1: should the Organization Admin also be refused (as purchasing does), or keep the exception (recommended)? Without the exception, an owner's leave needs a second admin or a manager of that branch to approve it.

## 8. Implementation results (rows 1–2, 2026-12-21)

Open item 1: the Organization Admin exception is kept, as recommended.

| Finding | As built | Main files |
|---|---|---|
| HR-01 | `DecideLeave::approve` refuses a request whose employee is linked to the approving user: 422 `SELF_APPROVAL`. The Organization Admin is exempt; the role is checked through a new `UserDirectory::isOrganizationAdmin()`. Rejecting one's own request still works. Leave rows carry `can_approve`: true only when the request is pending, the viewer holds `leave.approve`, and it is not their own request (or they are the Organization Admin). The Approve button shows only when `can_approve` is not false. | `backend/app/Modules/Hr/Application/Actions/DecideLeave.php`, `Presentation/Http/Controllers/LeaveRequestController.php`, `Users/Application/Contracts/UserDirectory.php`, `Users/Infrastructure/Directory/EloquentUserDirectory.php`, `frontend/src/features/hr/api.ts`, `pages/leave-pages.tsx` |
| HR-02 | `useUrlFilters` on the employees list (`branch`, `department`, `designation`, `status`, `q`, `page`) and the payroll-run list (`branch`, `period`, `kind`, `status`, `page`). Unknown status or kind values fall back to the default, and changing a filter resets the page. Rows link with the list state; the employee and payroll-run back arrows use `useBackTo`. | `pages/employees-page.tsx`, `payroll-runs-page.tsx`, `employee-page.tsx`, `payroll-run-page.tsx` |

| Check | Result | Log |
|---|---|---|
| New `HrAuditFixesTest`: a manager cannot approve their own leave (422 `SELF_APPROVAL`, `can_approve` false on their own request and true on another's), can reject it, and the admin approves it; the Organization Admin can approve their own | 2 passed (25 assertions) | `.claude/reports/fix-hr-phpunit-new.log` |
| Backend HR + Users + StoreBuilderB10 regression (`pos_test`) | 86 passed (1876 assertions) | `fix-hr-phpunit.log` |
| Pint | passed | `fix-hr-pint.log` |
| New `hr-payroll-audit.test.tsx`: Approve hidden on own request; employees and payroll-run filters from the URL; back arrows return to the filtered list | 4 passed | `fix-hr-vitest-new.log` |
| Vitest hr | 54 passed | `fix-hr-vitest.log` |
| Full vitest | 4411 passed, 3 skipped, 0 failed | `fix-hr-vitest-full.log` |
| Typecheck, lint (oxlint), build | 0 errors; build ok | `fix-hr-tsc.log`, `fix-hr-lint.log`, `fix-hr-build.log` |

No DB change. Not run: Playwright (off by default). Not tried in a real browser.
