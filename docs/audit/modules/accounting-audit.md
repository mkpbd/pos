# Module audit 8: Accounting

- **Date:** 2026-12-21 · branch `phase-8-ai` (HEAD `08d4671f`)
- **Status:** fix plan rows 1–2 **implemented** on 2026-12-21. See section 8.
- **Method:** I read the code, then ran a throw-away probe test on `pos_test` (not committed; output in `.claude/reports/audit-accounting-probe.log`). AC-02 comes from reading the frontend code. I did not test in a real browser because Playwright is off unless requested.

## 1. Scope

| Layer | Files |
|---|---|
| Routes | `accounting/*`: accounts (list, create, update, delete), journals (list, show, post, reverse), opening balances (show, set), ledger, settings (show, update), posting status, repost, transfers, reconciliations (list, create, show, update, lines, finish, undo, delete), export, mappings (show, replace), statements |
| Backend read | `AccountingController`, `BankingController`, `AccountMappingController`, `StatementController`, `AccountingExportController`; actions `SaveAccount`, `PostManualJournal`, `ManualLines`, `ReverseJournal`, `SetOpeningBalances`, `TransferMoney`, `ReconcileBank`; services `JournalWriter`, `BranchScope`, `AutomaticPosting`; journal unique indexes; `SystemRole` accounting permissions |
| Frontend read | `accounting/api.ts`, `pages/journal-pages.tsx`, `accounts-page.tsx`, `financial-reports-page.tsx`, `ledger-page.tsx`, `opening-balances-page.tsx`, `transfer-dialog.tsx`, `reconcile-pages.tsx`, `accounting-settings-page.tsx`, and the six existing tests |

## 2. What is already in good shape

- **Journals post once.** Manual journals, reversals, opening balances and transfers require an `Idempotency-Key`. The forms keep the key per payload and drop it only after success or a non-retryable error. The database backs this up with `journals_source_unique (organization_id, source_type, source_id, kind)` and `journals_reverses_unique`.
- **Automatic posting** runs in a queued job (3 tries) that is safe to repeat. Failures are saved in `accounting_posting_failures`, retried hourly by `accounting:post`, and listed on the settings page.
- **Balance and validity:** `JournalWriter` refuses unbalanced journals, lines with both or neither side, and fewer than two lines; amounts are NUMERIC strings. Inactive accounts are refused (`ACCOUNT_INACTIVE`).
- **Closed periods:** manual journals dated on or before the lock date are refused (`PERIOD_LOCKED`); automatic postings move to the first open day and keep the document date in the memo.
- **Reversal** locks the original, reverses only manual (or, through opening balances, opening) journals, and refuses a second reversal.
- **Chart of accounts:** system accounts cannot change type, be deactivated or be deleted; accounts with lines, sub-accounts or a mapping cannot be deleted or change type.
- **Bank reconciliation** locks the draft, allows one draft per account (`bank_reconciliations_one_draft`) and each journal line once (`journal_line_id` unique). Only the latest finished reconciliation can be undone.
- **Reading is branch-scoped:** the journal list, journal detail (404 outside the user's branches), ledger, statements and export all go through `BranchScope`. A branch named in a write must be one the user can access (`checkBranch`).
- **Org-wide setups already need all branches:** account mapping and bank reconciliation return 403 to a user limited to some branches.

## 3. Findings

### AC-01: Medium (access control). A branch-limited accountant can change organization-wide books

`SystemRole::Accountant` holds `accounting.manage`, and the role can be given for one branch only. Mapping and reconciliation refuse such a user because they affect every branch. These other organization-wide writes do not:

| Endpoint | What a one-branch accountant can do |
|---|---|
| `PATCH /accounting/settings` | Move the lock date for the whole organization, turn automatic posting off, change the fiscal year start and the posting start date |
| `POST /accounting/repost` | Re-post documents for the whole organization |
| `POST/PATCH/DELETE /accounting/accounts` | Add, rename, deactivate or delete accounts in the shared chart |
| `POST /accounting/journals` with no `branch_id` | Post an organization-level journal, which the same user then cannot open (404) |
| `POST /accounting/opening-balances` with no `branch_id` | Replace the organization's opening balances (the previous opening journal is reversed) |
| `POST /accounting/transfers` with no `branch_id` | Post an organization-level transfer |
| `GET /accounting/opening-balances` with no `branch_id` | Read the organization-level opening journal |

**Evidence** (probe, as an Accountant limited to one branch):

```
A0 guarded already: mappings=403 reconciliations=403
A3 opening balances status=201
A2 journal without branch status=201 branch=null own_view=404
A1 settings(lock date) status=200 locked_through=2026-12-20
A4 chart edit status=201
```

The problem is not the permission itself: the same user is correctly limited when they name a branch. It is that "no branch" means "the whole organization", and nothing checks that the user covers the whole organization.

- **Fix (recommended):** one shared helper, the same rule and message style that `BankingController::requireAllBranches` already uses (403). Apply it to settings update, repost and the three chart writes. In `checkBranch` (journals, opening balances) and the transfer check, a missing `branch_id` from a branch-limited user gets the same 403. The opening-balances read with no branch does the same.
- **Unchanged:** users with access to all branches (Organization Admin, or anyone granted `branches.access_all`) behave exactly as now. Note: the built-in Accountant role does not include `branches.access_all`, so an Accountant needs that grant for organization-wide changes. This is the same rule mapping and reconciliation already use. Branch-limited users keep everything for their own branches, and all reads (journals, ledger, statements, chart list, settings view).
- **Frontend:** the current user payload has no "limited to some branches" flag, so the forms still offer "No branch". The server's 403 shows as the form's error. Hiding the option would need a new field in `/me`; I do not propose that here (see section 7).
- **Files:** `AccountingController.php`, `BankingController.php` (reuse its helper; possibly move it to a small shared trait or `BranchScope` method), and a feature test for each refused endpoint plus the allowed own-branch paths.

### AC-02: Low (UX). Journal, chart and statement filters are lost after opening a row

| Page | State lost on back |
|---|---|
| Journals (`JournalsPage`) | from, to, source, account, search, branch, page |
| Chart of accounts (`AccountsPage`) | as of, branch |
| Financial statements (`FinancialReportsPage`) | as of, from, to, compare (and its dates), branch, account, level, hide zero |

Each list links to a journal or a ledger. Coming back resets the filters to their defaults (this month, today, all branches). An accountant drilling through a statement for last quarter must re-enter the period after every look. The statement type (`statement`) and the ledger's period and branch are already in the URL, so only these three pages need the change.

- **Fix:** the shared `useUrlFilters` hook used in modules 5–7, with defaults left out of the URL. The statement page keeps its `statement` key next to the new ones (the hook changes only its own keys). The journal detail's back arrow returns to the filtered list (`useListState` / `useBackTo`).
- **Files:** `journal-pages.tsx`, `accounts-page.tsx`, `financial-reports-page.tsx`, and tests.

## 4. Not issues (checked and ruled out)

- **A journal, reversal, opening balance or transfer posted twice:** a key is required, the form reuses it on retry, and unique indexes stop duplicates of automatic and reversal journals.
- **Reversing an automatic journal or a reversal:** refused (`JOURNAL_NOT_REVERSIBLE`).
- **Deleting an account that has lines:** refused (`ACCOUNT_IN_USE`); deactivate instead.
- **A transfer to the same account:** refused with a field error.
- **Reconciliation endpoints have no idempotency key:** finishing twice is refused (`RECONCILIATION_FINISHED`), a second draft is refused (`RECONCILIATION_OPEN`, 409), and line saves replace the set. A key would add nothing.
- **Lock date in the future:** refused (`before_or_equal:today`).
- **Branch-limited user naming another branch:** refused by `BranchScope` on every read and write.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | DB change |
|---|---|---|---|
| 1 | AC-01 | Settings update, repost and chart writes need all branches; a write or opening-balance read with no branch needs all branches. 403, same message style as reconciliation. Tests. | None |
| 2 | AC-02 | Journals, chart and statements filters in the URL; journal detail back arrow returns to the filtered list. Tests. | None |

No API shape changes. Row 1 only turns some 2xx answers into 403 for branch-limited users.

## 6. Baseline test results (executed 2026-12-21, before any change)

| Check | Result | Log |
|---|---|---|
| Backend Accounting tests (`pos_test`) | 80 passed (2083 assertions) | `.claude/reports/audit-accounting-phpunit.log` |
| Vitest accounting | 47 passed (6 files) | `.claude/reports/audit-accounting-vitest.log` |
| Probe (throw-away, not committed) | 1 passed; output above | `.claude/reports/audit-accounting-probe.log` |

Not run: Playwright (off by default). Not tried in a real browser.

## 7. Open items needing a decision

1. Row 1: should a branch-limited accountant still be able to **read** the organization settings and the full chart? I propose yes (reading is harmless and the forms need the chart).
2. Row 1: hide "No branch" in the journal, opening-balance and transfer forms for branch-limited users? That needs a new `/me` field (for example `all_branches: boolean`). Not proposed now; the server answer is enough to stop the write.

## 8. Implementation results (rows 1–2, 2026-12-21)

Open items: (1) reads stay open to branch-limited accountants, as recommended. (2) "No branch" is still offered in the forms; the server's 403 shows as the form error.

| Finding | As built | Main files |
|---|---|---|
| AC-01 | New `BranchScope::requireAllBranches(user, message)` (403 when the user lacks access to every branch). Used by settings update, repost, and account create / update / delete. `checkBranch` (journals, opening balances read and write) and the transfer check call it when `branch_id` is missing. A given `branch_id` is checked as before. Mapping and reconciliation keep their own guards. | `Accounting/Application/Services/BranchScope.php`, `AccountingController.php`, `BankingController.php` |
| AC-02 | `useUrlFilters` on the journals list (from, to, source, account, branch, q, page), the chart (as_of, branch) and the statements page (statement, as_of, from, to, compare and its dates, branch, account, level, hide_zero). An unknown level or comparison in the URL falls back to the default. The journal page's back arrow uses `useBackTo`. Switching statement keeps the other filters and clears `from`, as before. | `journal-pages.tsx`, `accounts-page.tsx`, `financial-reports-page.tsx` |

**Behaviour note.** The built-in Accountant role has no `branches.access_all`, so an Accountant needs that grant (or Organization Admin) for the organization-wide writes. The existing test `AccountingBooksTest::test_permissions_follow_the_roles` expected the old behaviour (a one-branch accountant posting a journal without a branch and changing settings). It now checks the new rule and adds an Accountant granted `branches.access_all` who keeps those writes.

| Check | Result | Log |
|---|---|---|
| New `AccountingAuditFixesTest` (`pos_test`): one-branch accountant gets 403 on the 9 organization-wide calls and nothing changes; the same user keeps own-branch journals, opening balances, transfers and reads; an all-branch accountant keeps every write | 3 passed | `.claude/reports/fix-ac-phpunit-new.log` |
| Backend Accounting suite | 83 passed (2123 assertions) | `fix-ac-phpunit.log` |
| Backend regression: `StaffLocaleTest`, `PayrollTest`, `ExportableListsTest`, `RouteGuardsTest` | 72 tests: 71 passed, 1 failed (`RouteGuardsTest`: `store/geo/thanas`, `geography/thanas`, `courier-webhooks/{courierId}`, the same failure as before, outside this module) | `fix-ac-regression.log` |
| Pint | passed | `fix-ac-pint.log` |
| New `accounting-audit.test.tsx`: journals URL drives the query, a filter change resets the page, the back arrow returns to the filtered list; plain back link from elsewhere; chart as-of and branch from the URL; statements filters from the URL and kept on switching statement; unknown values fall back | 5 passed | `fix-ac-vitest-new.log` (first run), `fix-ac-vitest.log` |
| Vitest accounting | 52 passed (7 files) | `fix-ac-vitest.log` |
| Full vitest | 4401 passed, 3 skipped, 1 failed: `storefront-checkout` BD2a, which times out under full-suite load; alone it passes 28/28 (`fix-ac-bd2a.log`) | `fix-ac-vitest-full.log` |
| Typecheck, lint (oxlint), build | 0 errors; build ok | `fix-ac-tsc.log`, `fix-ac-lint.log`, `fix-ac-build.log` |

Not run: Playwright (off by default). Not tried in a real browser.
