# UI/UX improvement 10: HR & Payroll

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `f1dda8f3`)
- **Status:** rows 1–5 approved ("yes, implement rows 1–5 with the recommended options") and implemented; checks in section 8.
- **Scope of this pass.** The pages where HR or a manager types work that can be lost, or pays money:
  - **employees** (list and the new / edit employee window);
  - **duty roster** (`/hr/roster`);
  - **payroll runs** (list, a run, the line editor and the *Pay* window);
  - **advances and loans** (*Give advance* window).

  The work these pages are used for: **add staff → plan the week's shifts → prepare, approve and pay the month's salaries → give an advance**.
- **Method:**
  - I counted, per file, the shared helpers each of the 24 HR pages and components uses: `UnsavedGuard`, required marks, the outside-click guard, `ConfirmDialog`, empty states. HR uses **none** of the first three yet.
  - I read the roster, payroll run, advances and employee form code in full, and checked on the server:
    - *Recalculate* on a draft run keeps the hand-entered additions, deductions, TDS and advance recovery (`PreparePayrollRun::build` re-reads them), so it needs no warning;
    - an advance is recovered each run as the smaller of the installment and what is still owed (`AdvanceBook`).
  - Click counts come from the UI code. No real browser (no Playwright without your go-ahead), so responsive and visual checks are "not done".

## 1. Pages and who uses them

| Page | Route | Permission | Used for |
|---|---|---|---|
| Employees | `/hr/employees`, `/:id` | `hr.view` (edit: `hr.manage`) | staff records, salary |
| Attendance, summary, late report | `/hr/attendance…` | `attendance.view` | punches and reports |
| Duty roster, shifts | `/hr/roster`, `/hr/shifts` | `attendance.view` (edit: `attendance.manage`) | the week's shifts |
| Leave | `/hr/leave`, `/hr/leave/requests` | `leave.request` / `leave.approve` | request and approve |
| Payroll runs | `/hr/payroll`, `/:runId` | payroll permissions | prepare, approve, pay |
| Advances | `/hr/advances` | payroll permissions | advances and loans |
| HR settings, holidays | `/hr/settings`, `/hr/holidays` | `hr.manage` | rules |
| My payslips, my roster | `/hr/my-…` | own | the employee's own view |

## 2. What already works well (keep it)

- Approving a run shows its totals (employees, gross, deductions, net) and the number of lines with warnings before it is confirmed; cancelling asks first.
- Lines with warnings are flagged in the run, with the reason.
- The preparer is told they cannot approve their own run when the organization asks for a second approver, instead of a failing *Approve* button.
- Paying and giving an advance send an Idempotency-Key and reuse it on a retry.
- The roster marks changed cells, counts them ("3 unsaved changes") and has *Discard* and *Save* for all of them at once.
- Employee and payroll lists keep their filters in the URL (HR-02).

## 3. Usability problems found

### UX-HR-01: Medium. Unsaved roster changes are thrown away by the week arrows, the branch list or a link

**Where:** duty roster.

**Problem.**
- Shifts are picked cell by cell and saved together. The page counts them ("12 unsaved changes").
- But moving to the next or previous week, *This week*, another branch, or any link rebuilds the grid from the server and drops every unsaved cell, without a word.
- Planning two weeks in a row is exactly when someone presses the next-week arrow before *Save*.

**Proposal.**
- With unsaved cells, the week buttons and the branch list first ask: "Discard 12 unsaved changes?" *Discard* / *Cancel*.
- `UnsavedGuard` for links, Back and closing the tab.

| | Before | After |
|---|---|---|
| Next week / other branch / a link with unsaved cells | changes gone, no warning | asked first |

### UX-HR-02: Medium. The *Pay* window does not say how much is about to be paid

**Where:** a payroll run, *Pay*.

**Problem.**
- The window shows a date, a method, a reference and "Pay all (12)", or a list of lines with editable amounts.
- It never shows the total that *Pay* will pay out: the payer has to add it up from the run page behind the window. This is the step where money leaves.
- A click outside the window closes it and loses the selected lines and typed amounts.

**Proposal.**
- Above the buttons: "Pays 12 employees · BDT 284,500.00", updated as lines are ticked and amounts typed (the sum of what is still due, or of the typed amounts). It is a preview of what is sent; the server still checks every amount.
- A click outside does nothing (as in modules 5–8). *Cancel*, × and Esc still close it.

| | Before | After |
|---|---|---|
| See the total before paying | add it up by hand | shown, live |
| Stray click outside with chosen lines | choices lost | window stays |

### UX-HR-03: Medium. The employee form does not mark its 4 required fields, and a stray click throws ~20 fields away

**Where:** *New employee* / *Edit employee*.

**Problem.**
- The form has about 20 fields in a scrolling window. *Name*, *Phone*, *Branch* and *Joined on* are required; nothing marks them. The user finds out after *Save*, often scrolled to another part of the form.
- A click outside the window closes it, and everything typed is lost.

**Proposal.**
- The shared required marks on those 4 fields and the "Fields marked * are required." note.
- A click outside does nothing. *Cancel*, × and Esc still close it.

| | Before | After |
|---|---|---|
| Required fields marked | 0 of 4 | 4 of 4 |
| Stray click outside a typed employee | all lost | window stays |

### UX-HR-04: Low. *Give advance* does not show how it will be repaid, nor mark what is required

**Where:** advances, *Give advance*.

**Problem.**
- The user types an amount and a monthly installment, but has to work out how many months it takes and when it ends.
- *Employee*, *Amount*, *Installment*, *Given on* and *Start month* are required; nothing marks them. A click outside loses the entry.

**Proposal.**
- Under the installment: "Planned: 5 monthly installments, Jan 2027 – May 2027 (the last one BDT 2,000.00)." It follows the server's rule (each run recovers the installment or what is left, whichever is smaller) and is a plan: a draft run can still change a month's recovery.
- Required marks, the note, and no close on an outside click.

| | Before | After |
|---|---|---|
| Know the repayment months before giving | work it out | shown |
| Required fields marked | 0 of 5 | 5 of 5 |

### UX-HR-05: Low. Empty filtered lists read as "none at all"

**Where:** employees, payroll runs.

**Problem.**
- Payroll runs filtered by a month or status that has none say "No payroll runs yet.", as if payroll had never been run.
- Employees say "No employees found" whether the search or a filter matched nothing. Clearing means resetting up to 5 filters by hand.

**Proposal.**
- When a filter is set: "Nothing matches these filters" with *Clear filters*, which resets them to the list's defaults (employees: active staff). The unfiltered texts stay.

| | Before | After |
|---|---|---|
| Back from a filter with no match | reset up to 5 filters by hand | 1 click |

## 4. Not reviewed in this pass, and considered but not proposed

- **Not reviewed in depth:** attendance and its import, leave, holidays, shifts, commission, the employee's own pages, and HR settings. Their forms are short or read only; I make no claim about them.
- **Considered, not proposed: a warning before *Recalculate*.** It keeps the hand-entered amounts (checked on the server), so nothing is lost.
- **Considered, not proposed: a guard on the payroll line editor.** It is one row with *Save* / *Cancel*, opened and closed in place.
- **Considered, not proposed: an empty state for advances.** The list starts on *open* advances, and "No advances or loans." is then accurate enough with the status filter beside it.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | Files | Risk |
|---|---|---|---|---|
| 1 | UX-HR-01 | ask before the week, *This week* or branch change drops unsaved cells; `UnsavedGuard` | `hr/pages/roster-page.tsx`, i18n `hr` | low |
| 2 | UX-HR-02 | live "Pays N employees · total" in the *Pay* window; no close on outside click | `hr/pages/payroll-run-page.tsx`, i18n | low; display only, the server still checks |
| 3 | UX-HR-03 | required marks + note; no close on outside click, employee form | `hr/components/employee-form.tsx` | low |
| 4 | UX-HR-04 | repayment plan line, required marks, no close on outside click, *Give advance* | `hr/pages/advances-page.tsx`, i18n | low; display only |
| 5 | UX-HR-05 | filtered empty state with *Clear filters*, employees and payroll runs | `employees-page.tsx`, `payroll-runs-page.tsx` | low |

All rows are frontend only: no API, database, permission or payroll-logic change. Nothing is paid, recovered or saved for the user. Each row gets a test; the existing tests must stay green.

## 6. Baseline and verification

- Baseline before any change: `features/hr`: **7 test files, 54 tests passed** (`.claude/reports/uxhr-baseline-vitest.log`, HEAD `f1dda8f3`).
- Planned checks after the change:
  - typecheck, lint, build;
  - the new tests, and the same tests with the fixes removed (they must fail);
  - the HR tests and the full Vitest suite (`--maxWorkers=4`).

  Browser checks: not done unless you ask (no Playwright).

## 7. Decisions taken while implementing

- **Roster (UX-HR-01).** The editor reports its unsaved count to the page. The week arrows, *This week* (only when it is another week) and the branch list call one `ask()`: with unsaved cells it opens the shared `ConfirmDialog` "Discard N unsaved changes?" (*Discard changes* / *Cancel*); without, it moves at once. `UnsavedGuard` covers links, Back and closing the tab. *Cancel* keeps every picked cell.
- **Pay preview (UX-HR-02).** The total is the sum of each line's *remaining* when *Pay all* is ticked, or of the typed amounts of the chosen lines, added in decimal strings (`sumDecimals`), never floats. While a typed amount is not valid money the total shows "—" (the existing validation still names the line). It is display only: the request body is unchanged and the server still checks each amount.
- **Employee form (UX-HR-03).** `FormField required` on *Name*, *Phone*, *Joining date* and *Branch*. `BranchSelect` got an optional `required` prop that puts `aria-required` on its trigger (its other callers are unchanged). The existing client and server checks are unchanged.
- **Give advance (UX-HR-04).**
  - The plan comes from `installmentPlan(amount, installment)` in `payroll-helpers.ts`. It works in whole cents with `BigInt`: months = ⌈amount ÷ installment⌉, the last = amount − (months − 1) × installment, as `AdvanceBook` recovers it.
  - Shown only when both are valid money, 0 < installment ≤ amount, and the start month is set. Three texts: one installment; equal installments; or "(the last one X)" when the last is smaller.
  - Months are named in the user's language (`useMonthLabel`).
  - *Employee* is starred too; its search box carries `aria-required` and an accessible name ("Employee").
- **Filtered empty states (UX-HR-05).**
  - "Filtered" means any filter differs from the list's own default (employees: status *active*, no branch, department, designation or search; runs: no branch, month, type or status).
  - *Clear filters* writes those defaults back to the URL, page 1.
  - The texts reuse `purchasing.filter.noMatch` / `purchasing.filter.clear`, as modules 3–9 do.
- **Outside click.** `onInteractOutside` prevents closing on the *Pay*, employee and *Give advance* windows. *Cancel*, × and Esc still close them.
- **Not changed:** any API, payload, permission, payroll calculation or database object.

## 8. Results and checks

Files changed:
- `frontend/src/features/hr/pages/roster-page.tsx`, `payroll-run-page.tsx`, `advances-page.tsx`, `employees-page.tsx`, `payroll-runs-page.tsx`;
- `frontend/src/features/hr/components/employee-form.tsx`, `hr-shell.tsx`;
- `frontend/src/features/hr/payroll-helpers.ts` (`shiftPeriod`, `installmentPlan`);
- `frontend/src/i18n/{en,bn}/hr.ts` (6 keys each);
- new test `frontend/src/features/hr/ux-hr-payroll.test.tsx` (7 tests).

| Finding | Before | After (as built) |
|---|---|---|
| UX-HR-01 | next week / branch / link drops unsaved cells silently | asked first; *Cancel* keeps them |
| UX-HR-02 | total to be paid not shown; outside click loses choices | "Pays N employees · total", live; window stays |
| UX-HR-03 | 0 of 4 required fields marked; outside click loses ~20 fields | 4 of 4 marked + note; window stays |
| UX-HR-04 | repayment months worked out by hand; 0 of 5 required marked | plan line shown; 5 of 5 marked + note; window stays |
| UX-HR-05 | filtered empty lists read "No payroll runs yet." / "No employees found" | "Nothing matches these filters" + *Clear filters* (1 click) |

Checks run (logs in `.claude/reports/`):

| Check | Result | Log |
|---|---|---|
| `npm run typecheck` | exit 0 | `uxhr-typecheck.log` |
| `npm run lint` | exit 0 (one older warning in `store-builder`, not this change) | `uxhr-lint.log` |
| `npm run build` | exit 0 | `uxhr-build.log` |
| new tests | 7 passed | `uxhr-vitest-new.log` |
| new tests, fixes stashed (helper kept) | 6 failed, 1 passed (the helper unit test) | `uxhr-vitest-without-fix.log` |
| new tests, only `onInteractOutside` removed | 3 failed (the three outside-click tests) | `uxhr-vitest-without-outside.log` |
| `features/hr` | 8 files, 61 passed (baseline 7 files, 54) | `uxhr-vitest-module.log` |
| full Vitest `--maxWorkers=4` | 4495 passed, 1 failed, 3 skipped (579 files). The failure is `storefront-checkout.test.tsx` › delivery areas (BD2a), a 5 s timeout under load. It is outside HR, and the same file failed this way in module 8 | `uxhr-vitest-full.log` |
| that storefront file alone | 28 passed | `uxhr-vitest-rerun-flaky.log` |

Not done: real-browser and responsive checks (no Playwright without your go-ahead).
