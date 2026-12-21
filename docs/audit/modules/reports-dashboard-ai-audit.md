# Module audit 9: Reports, Dashboard & AI

- **Date:** 2026-12-21 · branch `phase-8-ai` (HEAD `f0206066`)
- **Status:** fix plan rows 1–2 **implemented** on 2026-12-21. See section 8.
- **Method:** I read the code: the authorization, branch-scope, cost-visibility and tenant paths of every entry point, plus the frontend pages. The existing tests already cover the risky paths (listed in section 2), so I ran no new probe. Both findings come from reading the frontend code. I did not test in a real browser because Playwright is off unless requested.

## 1. Scope

| Layer | Files |
|---|---|
| Routes | `GET /dashboard`, `GET /reports`, `GET /reports/{key}` (JSON and exports); `ai/ask`, `ai/explain-reorder`, `ai/insights`, `ai/customer-insights`, `ai/settings` (show, update), `ai/usage`; public `store/assistant/messages`, `store/assistant/conversations/current`; admin `storefront/assistant/conversations`, `summary` |
| Backend read | `ReportController`, `ReportRunner`, `ParameterResolver`, `ReportContext::scopeBranches`, the helpers the 37 reports use (`SalesFacts`, `JournalBalances`, `LowStock`), `LoyaltyLiabilityReport`, `SendDailySummaryCommand`; AI tools (`ReportTool`, `DashboardKpisTool`, `AnalyticsTool`, `ReorderSuggestionsTool`, shopper `OrderStatusTool` / `MyOrdersTool`), `InsightsCalculator`, `BusinessInsights::forUser`, `ShopperAssistant::find`, `ShopperConversations`, `AssistantConversation` (tenant scope), `UsageMeter`, `AiRunner`, rate limiters, `UpdateAiSettingsRequest`, API key handling |
| Frontend read | `dashboard/pages/dashboard-page.tsx`, `reports/pages/report-page.tsx`, `reports/components/report-filters.tsx`, `ai/pages/ai-insights-page.tsx`, `ai/components/ask-panel.tsx`, `business-insights.tsx`, `customer-insights.tsx`, `ai/api.ts`, `auth/api.ts` (cache clearing) |

## 2. What is already in good shape

- **One gate for every report.** `ParameterResolver` validates every parameter and checks that every id belongs to the organization. The branch scope is the user's accessible branches ∩ `branch_id`, and a store must be in that scope. Every report applies it through `ReportContext::scopeBranches`, directly or through its helper (`SalesFacts`, `JournalBalances`, `LowStock`). Tested in `ReportAccessTest` (branch-limited users and other tenants, parameter validation, timezone, every report on an empty organization).
- **Per-report permission** (`reports.view`, `reports.financial`, `accounting.view`), checked again on export.
- **Cost columns** are removed without `products.view_cost` from the JSON, the exports (rows and totals) and the AI tools.
- **Dashboard:** cashiers see their branch without profit or web orders. The one-minute cache is keyed by branch scope and never shared (tested).
- **AI tools act as the asking user.** Each tool checks its permission (`dashboard.view`, `purchases.view`, the report's permission). Branch and store arguments go through the same report gate, so the model cannot reach outside the user's scope. Tools cannot write (`ToolsAreReadOnlyTest`).
- **Insights** are computed per branch scope and cost visibility. A shared cached row is used only for one branch or for all branches; mixed scopes are computed for exactly that scope.
- **Shopper assistant:**
  - order tools only find the signed-in shopper's own orders;
  - a conversation is found by a hashed browser token, and a conversation belonging to another customer is not returned;
  - the conversation model has the organization global scope;
  - rate limits apply per IP (per minute and per hour), with a store-wide daily cap on new conversations.
- **Budget:** checked before every AI run. It is a soft cap: calls already running when the cap is reached may finish, bounded by the rate limits.
- **Secrets:** the provider key is server configuration only. It is never stored per organization or returned by the settings API.
- **Daily summary e-mail:** each recipient gets figures in their own branch scope, and purchasing parts only with the matching permission.

## 3. Findings

### RD-01: Low (UX, cost). The Ask answer is lost after opening its report

The Ask tab (`ask-panel.tsx`) keeps the question, branch and answer in component state and the `useMutation` result. An answer that used a report shows an "open the full report" link. Following it and pressing Back remounts the panel empty. To see the answer again, the user must ask again, which makes a new model call and uses the organization's monthly AI budget.

- **Fix (recommended):** keep the last answer (question, branch, answer) in the React Query cache under an `ai` key, set on success and read when the panel mounts. It stays in memory only. It is cleared on sign-out, sign-in and organization switch, because `auth/api.ts` already calls `queryClient.clear()` there. Nothing goes to `localStorage` or `sessionStorage`. Asking a new question replaces it.
- **Files:** `ai/api.ts`, `ai/components/ask-panel.tsx`, plus a test.

### RD-02: Low (UX). Insights forget their period and branch

The AI page keeps its tab in the URL (`?tab=`). The business-insights period (daily / monthly) and branch, and the customer-insights branch, are component state. The shortage card links to `/purchasing/reorder`, and Back resets the view to daily, all branches. Reports and the dashboard already keep their filters in the URL.

- **Fix:** `useUrlFilters` for `period` and `branch` (prefix `insights.`) and `branch` (prefix `customers.`), next to the existing `tab` key. The hook changes only its own keys. Insights are cached server-side, so restoring them costs no new model call.
- **Files:** `ai/components/business-insights.tsx`, `customer-insights.tsx`, plus tests.

## 4. Not issues (checked and ruled out)

- **Report export bypassing the permission or cost rules:** export runs the same permission check and strips cost columns from rows and totals.
- **AI used to read another branch:** tool arguments go through `ParameterResolver` / `StoreAccess`; an out-of-scope branch is an error returned to the model.
- **Shopper reading another shopper's order or conversation:** customer-scoped lookups and token hashes; covered by `ShopperToolsTest` and `StoreAssistantTest`.
- **Loyalty liability shows every customer to a branch-limited user:** customers and points are organization-wide everywhere in the app (module 6), so a branch filter has no meaning here.
- **Ask submitted twice:** the button and Enter are blocked while a question is running.
- **Budget overrun by concurrent calls:** a soft cap by design, bounded by the rate limits (above).

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | DB change |
|---|---|---|---|
| 1 | RD-01 | Last Ask answer kept in the in-memory query cache (cleared on sign-out / switch); restored when the Ask tab mounts. Test. | None |
| 2 | RD-02 | Business and customer insights period/branch in the URL. Tests. | None |

No backend or API changes.

## 6. Baseline test results (executed 2026-12-21, before any change)

| Check | Result | Log |
|---|---|---|
| Backend Reports and AI tests (`pos_test`) | 119 passed (2400 assertions) | `.claude/reports/audit-reports-phpunit.log` |
| Vitest dashboard, reports, ai | 84 passed (13 files) | `.claude/reports/audit-reports-vitest.log` |

Not run: Playwright (off by default). Not tried in a real browser. No live AI provider call (tests use the fake model).

## 7. Open items needing a decision

1. Row 1: keep only the **last** answer (recommended), or a short history of the session's answers? A history would need a list UI, which this plan does not add.

## 8. Implementation results (rows 1–2, 2026-12-21)

Open item 1: only the last answer is kept, as recommended.

| Finding | As built | Main files |
|---|---|---|
| RD-01 | `useAskMutation` writes the last answer (`{question, branch_id, answer}`) to the query cache key `['ai', 'last-answer']` on success, and clears it when a new question starts (so a failed question leaves nothing stale). `useLastAnswer()` observes the key (in memory, kept for the session's lifetime; `queryClient.clear()` on sign-in, sign-out and organization switch removes it). `AskPanel` restores the question, branch and answer when it mounts. | `frontend/src/features/ai/api.ts`, `components/ask-panel.tsx` |
| RD-02 | `useUrlFilters` on business insights (`insights.period`, `insights.branch`) and customer insights (`customers.branch`), next to the page's `tab` key. An unknown period falls back to daily; a branch not in the user's list falls back to all branches. | `components/business-insights.tsx`, `components/customer-insights.tsx` |

| Check | Result | Log |
|---|---|---|
| New `reports-dashboard-ai-audit.test.tsx`: answer, question and branch shown again after leaving the page and coming back, with one model call; a failed new question clears the remembered answer; insights period and branch from the URL and kept with the other keys; unknown period / branch fall back; customer insights branch from the URL | 5 passed | `.claude/reports/fix-rd-vitest-new.log` |
| Vitest dashboard, reports, ai | 89 passed (14 files) | `fix-rd-vitest.log` |
| Full vitest | 4407 passed, 3 skipped, 0 failed | `fix-rd-vitest-full.log` |
| Typecheck, lint (oxlint), build | 0 errors; build ok | `fix-rd-tsc.log`, `fix-rd-lint.log`, `fix-rd-build.log` |

No backend change, so no backend test run was needed. Not run: Playwright (off by default). Not tried in a real browser.
