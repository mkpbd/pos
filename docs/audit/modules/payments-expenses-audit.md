# Module audit 7: Payments & Expenses

- **Date:** 2026-12-21 · branch `phase-8-ai` (HEAD `f9a9618b`)
- **Status:** fix plan rows 1–3 **implemented** on 2026-12-21 (payment-method order for the report). See section 8.
- **Method:** I read the code. PE-01 was observed as a real failure during audit 5's regression run (`.claude/reports/fix-ps-regression.log`) and traced to its query; no new probe was needed. PE-02 and PE-03 come from reading the frontend code and its tests. I did not test in a real browser because Playwright is off unless requested.

Cash register sessions (open, cash movements, close) were already examined in audit 5. This audit covers the payments ledger, the session report, cash registers and expenses / income.

## 1. Scope

| Layer | Files |
|---|---|
| Routes | `GET /payments`, `cash-registers` (list, create, update), `register-sessions` (list, current, show), `expense-categories` (CRUD), `expenses` (list, create, show, void) |
| Backend read | `RecordExpense`, `VoidExpense`, `ExpenseController` (rules), `ExpenseCategoryController::destroy`, the expenses migration (FK), `EloquentPaymentLedger` (`INSUFFICIENT_CASH`, session lookup), `RegisterSessionController` (index, show, scoping), `CashRegisterController::update`, `PaymentsPresenter::sessionReport`, `JournalWriter` (period lock for automatic postings) |
| Frontend read | `payments/pages/payment-pages.tsx` (ledger, customer payments), `expenses/pages/expenses-page.tsx`, `expenses/api.ts`, `registers/components/session-report.tsx`, and the four existing tests of these features |

## 2. What is already in good shape

- **Recording an expense or income** requires an `Idempotency-Key`. The form keeps the key per payload across retryable errors.
- **Void** locks the entry and refuses a second void (`ALREADY_VOIDED`, tested). An expense booked on a supplier's account cannot be voided on its own (`EXPENSE_ON_ACCOUNT`).
- **Cash** always goes through a register session (`CASH_SESSION_REQUIRED`), and the ledger refuses to pay out more than the drawer holds (`INSUFFICIENT_CASH`, tested). This one check covers expenses, cash outs, supplier payments and refunds.
- **Validation:** amount > 0 with 2 decimals; date no later than today in the organization's timezone; category must be active and of the same type; branch must be active and accessible.
- **Branch scoping:** the payments list, the session list and session detail, and register update are all limited to the caller's branches.
- **Categories** in use cannot be deleted (`restrictOnDelete` + `ReferentialIntegrity::deleteOrFail`).
- **Closed periods:** an expense dated in a locked period still records. Its journal is posted on the first open day, keeps the document date, and says so in the memo. This is by design (`JournalWriter`, ACC2).

## 3. Findings

### PE-01: Low. The session report lists methods and sources in a random order

`PaymentsPresenter::sessionReport` builds `by_method` and `by_source` from one query with `GROUP BY method, source_type, direction` and **no `ORDER BY`**. PostgreSQL does not promise any order for grouped rows, and the screen and printed X/Z report show the rows in the order received. So the same session can list "Cash in" before "Cash out" on one view and after it on the next. `by_wallet`, built next to them, is sorted.

**Evidence:** during audit 5's regression, `CashRegisterTest::test_a_session_is_opened_moved_and_closed_with_its_variance` read "Cash in" where it expected "Cash out" at `by_source.1`. Run alone, it passed 3 times out of 3. The test is right to expect a fixed order; the report does not give one.

- **Fix:** sort `by_method` by the `PaymentMethod` case order (cash first) and `by_source` by the order of `SOURCE_LABELS` (sales, cancellations, refunds, …); unknown types go last. No change to amounts or fields.
- **Files:** `Payments/Presentation/Http/Support/PaymentsPresenter.php`, plus a test of the order.

### PE-02: Low (UX). Payments, expenses and customer-payment lists forget their filters

| Page | State lost |
|---|---|
| Payments ledger (`PaymentsPage`) | from, to, method, wallet, direction, source, search, page |
| Customer payments (`CustomerPaymentsPage`) | search, page |
| Expenses and Income tabs (`EntriesTab`) | from, to, category, voided, search, page |

The payments ledger links each row to its register session. Going back loses the date range (it resets to this month) and every other filter. A reload or a shared link loses them on all three pages.

- **Fix:** `useUrlFilters` (from audit 5). The expenses and income tabs share one component, so their keys get the tab's type as a prefix. That way the income tab does not pick up the expense tab's filters. The browser's Back button then returns to the filtered ledger.
- **Files:** `payment-pages.tsx`, `expenses-page.tsx`, plus tests.

### PE-03: Low (tests). The expense void and the retry key have no frontend tests

The two features have 4 frontend tests: two Bangla rendering checks, one list, and one record flow. Nothing covers voiding an expense (reason required, button disabled while sending, list refreshed), or that a retried record reuses its `Idempotency-Key`. The server side of both is tested.

- **Fix:** add those two tests. No production code change.

## 4. Not issues (checked and ruled out)

- **An expense recorded twice:** requires a key, and the form reuses it on a retry.
- **An expense voided twice:** locked, and the second void is refused.
- **Paying out more cash than the drawer holds:** refused in the ledger for every cash-out path.
- **Deactivating a register while a session is open:** allowed. It only stops new sessions; the open one can still take sales and be closed. That is a reasonable rule, so I propose no change.
- **Expense dated in a locked accounting period:** posted on the first open day by design (above).

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | DB change |
|---|---|---|---|
| 1 | PE-01 | Fixed order for `by_method` and `by_source` in the session report. Test. | None |
| 2 | PE-02 | Payments ledger, customer payments and expenses/income list filters in the URL (income and expense keys kept apart). Tests. | None |
| 3 | PE-03 | Frontend tests for expense void and for retry-key reuse. | None |

Recommended: all three. Each is small. Row 1 also removes a known flaky test.

## 6. Baseline test results (executed 2026-12-21, before any change)

| Check | Result | Log |
|---|---|---|
| Backend Payments and Expenses tests (`pos_test`) | 17 passed (283 assertions) | `.claude/reports/audit-payments-phpunit.log` |
| Vitest payments and expenses | 4 passed (3 files) | `.claude/reports/audit-payments-vitest.log` |

Not run: Playwright (off by default). Not tried in a real browser.

## 7. Open items needing a decision

1. Row 1: is the `PaymentMethod` order (cash, card, mobile banking, bank transfer, cheque, cash on delivery, online gateway) the order cashiers expect on the Z report? The alternative is alphabetical.

## 8. Implementation results (rows 1–3, 2026-12-21)

You approved rows 1–3 with the recommended options: the report uses the payment-method order. No database change.

| Finding | As built | Main files |
|---|---|---|
| PE-01 | `sessionReport` sorts `by_method` by `PaymentMethod::cases()` order and `by_source` by `SOURCE_LABELS` key order. Unknown values go last, alphabetically. Amounts and fields are unchanged. | `Payments/Presentation/Http/Support/PaymentsPresenter.php` |
| PE-02 | `useUrlFilters` on the payments ledger (from, to, method, wallet, direction, source, search, page), customer payments (search, page) and the expenses/income tabs (from, to, category, voided, search, page, keys prefixed `expense.` / `income.`). The expenses page's open tab is in the URL (`tab`). The hook now changes only its own keys, so the two tabs' filters and the `tab` key live side by side. Earlier pages behave as before. | `frontend/src/lib/use-url-filters.ts`, `payment-pages.tsx`, `expenses-page.tsx` |
| PE-03 | Tests for the expense void (reason required, Void disabled until typed, list refreshed) and for key reuse when recording is retried after a 503. | `frontend/src/features/expenses/payments-expenses-audit.test.tsx` |

Checks executed after the change:

| Check | Result | Log |
|---|---|---|
| New `PaymentsAuditFixesTest` (`pos_test`): rows written out of order (cash out, cash in, then a card + cash sale) come back as methods `cash, card` and sources `sale, cash_in, cash_out`; the sales total is unchanged | 1 passed | `.claude/reports/fix-pe-phpunit.log` |
| New `payments-expenses-audit.test.tsx`: void flow; retry key reuse; ledger and customer-payment URLs drive the query; expenses tab and filters from the URL, tabs keep separate keys | 5 passed | `fix-pe-vitest-new.log` |
| Pint (Payments), frontend `tsc` | passed / 0 | `fix-pe-pint.log`, `fix-pe-tsc.log` |
| Frontend lint | 0 | `fix-pe-lint.log` |
| Regression: Payments, Expenses, Sales, Layaways and Shared tests (`pos_test`) | 291 tests: 289 passed, 1 skipped, 1 failed: `RouteGuardsTest`, the same 3 unrelated routes as in audits 3a–6. `CashRegisterTest` passed. | `fix-pe-regression.log` |
| Full vitest (includes the pages from audits 5 and 6 that share `useUrlFilters`) | 4397 passed, 3 skipped (560 files) | `fix-pe-vitest-full.log` |
| `npm run build` | exit 0 | `fix-pe-build.log` |

Not run: Playwright (off by default). Not tried in a real browser.
