# UI/UX improvement 9: Reports, Dashboard & AI

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `4d7aa85b`)
- **Status:** rows 1–4 approved with the recommended options and implemented; results in section 8. Frontend only.
- **Scope of this pass.** The whole module; it has three pages:
  - **Dashboard** (`/dashboard`): key figures, trend, channels, branches, top products, low stock, recent sales;
  - **Reports** (`/reports` and `/reports/:key`): the catalogue and any report;
  - **AI** (`/ai`): Ask, business insights and customer insights.

  The work these pages are used for: **check the period → open the report behind a figure → narrow it with filters → export**, and **ask a question**.
- **Method:**
  - I read the three pages and their components (`report-filters`, `date-range-filter`, `ask-panel`, the insights tabs), following those tasks.
  - I counted the reports the server registers: **34** in `ReportRegistry`, shown in 5 groups.
  - I checked that `sales_by_product` takes `date_from`, `date_to` and `branch_id`, the same names the dashboard uses.
  - Click counts come from the UI code. No real browser (no Playwright without your go-ahead), so responsive and visual checks are "not done".
- **Read only.** Nothing on these pages changes data, so none of the findings concern financial or stock safety.

## 1. Pages and who uses them

| Page | Route | Permission | Used for |
|---|---|---|---|
| Dashboard | `/dashboard` | `dashboard.view` | the period at a glance |
| Reports catalogue | `/reports` | `reports.view`, `reports.financial` or `accounting.view` | pick a report |
| Report | `/reports/:key` | the same, plus the report's own permission | filter, sort, export |
| AI | `/ai` | `ai.ask` or `ai.insights` | ask a question, read insights |

## 2. What already works well (keep it)

- Report filters, sort and paging live in the URL, and the defaults are written into it, so a shared link shows exactly the same report.
- A report says why it cannot run (range too long, a filter problem, not allowed) instead of a generic error, and an empty report explains itself.
- Cost columns the user may not see are named in a note instead of vanishing.
- The trial balance and balance sheet state their own balance check with both figures.
- Ask: Enter sends and Shift+Enter adds a line, never while a Bangla input method is composing; the answer survives a visit to its report (RD-01); the tools the AI used are shown.
- The dashboard's change arrows colour returns the other way round (more returns is bad news).

## 3. Usability problems found

### UX-RD-01: Medium. 34 reports and no way to find one by name

**Where:** the reports catalogue.

**Problem.**
- The catalogue lists every report the user may run in five groups: sales, inventory, purchasing, finance, customers.
- To find "VAT summary" or "Payables aging" the user has to guess its group and read the cards. On a phone that is a long scroll.

**Proposal.**
- A *Find a report* box above the groups. Typing filters the cards by title and description, in the language shown, and hides empty groups.
- When nothing matches: "No report matches “…”" with *Clear*.
- Nothing is sent to the server; the list is the one already loaded.

| | Before | After |
|---|---|---|
| Open a report whose group is not obvious | scan up to 34 cards in 5 groups | type a word, 1 click |

### UX-RD-02: Medium. The dashboard's *Full report* opens a different period than the one on screen

**Where:** dashboard, *Top products* card, *Full report*.

**Problem.**
- The link goes to `/reports/sales_by_product` with no filters. The report then uses its own default range (and all branches).
- A manager looking at **last month for one branch** clicks *Full report* and sees **another period for all branches**, with no sign that it changed. The figures do not match the card they came from.

**Proposal.**
- *Full report* carries the dashboard's `date_from`, `date_to` and `branch_id` (when one is chosen), so the report opens on the same period and branch.

| | Before | After |
|---|---|---|
| Top products → full report on the same period and branch | re-enter dates and branch by hand | 1 click |

### UX-RD-03: Low. An empty report offers no way back to its defaults

**Where:** any report.

**Problem.**
- With filters that match nothing, the report says "No records match these filters. Try a longer period or fewer filters.", but the user has to undo each filter by hand.

**Proposal.**
- When a filter differs from the report's defaults, the empty state gets *Reset filters*. It returns the report to its default period and filters (the same as opening it from the catalogue).

| | Before | After |
|---|---|---|
| Back from an empty report | undo each filter | 1 click |

### UX-RD-04: Low. What a dashboard figure means is only in a mouse tooltip

**Where:** the six key figures (total sales, today's revenue, orders, gross profit, average ticket, returns).

**Problem.**
- Each figure has an explanation ("POS and delivered online orders, after discounts and returns, excluding tax."), but only as the heading's `title`. It shows on mouse hover only: not on a phone, not by keyboard, and a screen reader does not reliably read it.
- These definitions matter when a figure is compared with a report.

**Proposal.**
- A small ⓘ button next to each figure's name opens the explanation (the shared `Popover`), by tap, click or keyboard. The heading keeps its `title`.

| | Before | After |
|---|---|---|
| Read a figure's definition on a phone or by keyboard | not possible | 1 tap |

## 4. Not reviewed in this pass, and considered but not proposed

- **Not reviewed in depth:** the chart components (shared with other modules) and the AI settings card on the organization page.
- **Considered, not proposed: make each key figure open "its" report.** The figures are defined for the dashboard (e.g. POS plus delivered online orders, excluding tax). No report matches each definition exactly, so a click could lead to a different number and look like an error.
- **Considered, not proposed: carry the dashboard period into *All reports*.** The catalogue has no period; each report has its own default.
- **AI tabs:** no usability problem found. The insights are read only, and the one action (*Reorder*) goes to the reorder page, where nothing is ordered without the user.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | Files | Risk |
|---|---|---|---|---|
| 1 | UX-RD-01 | *Find a report* box on the catalogue | `reports/pages/reports-page.tsx`, i18n `reports` | low; client-side filter of the loaded list |
| 2 | UX-RD-02 | *Full report* carries the dashboard's period and branch | `dashboard/pages/dashboard-page.tsx` | low |
| 3 | UX-RD-03 | *Reset filters* on an empty report with non-default filters | `reports/pages/report-page.tsx`, i18n | low |
| 4 | UX-RD-04 | ⓘ button with the figure's definition | `dashboard-page.tsx`, i18n `dashboard` | low |

All rows are frontend only: no API, database or permission change. Each row gets a test; the existing tests must stay green.

## 6. Baseline and verification

- Baseline before any change: `features/dashboard`, `reports`, `ai`: **14 test files, 89 tests passed** (`.claude/reports/uxrd-baseline-vitest.log`, HEAD `4d7aa85b`).
- Planned checks after the change:
  - typecheck, lint, build;
  - the new tests, and the same tests with the fixes removed (they must fail);
  - the module tests and the full Vitest suite (`--maxWorkers=4`).

  Browser checks: not done unless you ask (no Playwright).

## 7. Decisions

1. Rows: all four approved with the recommended options.
2. Not done, as proposed: key figures opening "their" report, and the dashboard period on *All reports* (section 4).

## 8. Implementation results

### What changed, per row

| Row | Item | As built | Files |
|---|---|---|---|
| 1 | UX-RD-01 | A *Find a report* search box above the groups. It matches the typed text, ignoring case, in each report's title and description as shown (so in Bangla when the screen is in Bangla). Groups without a match are hidden. With no match: "No report matches “…”" and *Clear*. The search is not kept in the URL; the list is the one already loaded. | `reports/pages/reports-page.tsx`, i18n `reports` (en, bn) |
| 2 | UX-RD-02 | *Full report* on *Top products* links to `/reports/sales_by_product?date_from=…&date_to=…` plus `branch_id` when a branch is chosen: the same values the dashboard sent to the server. | `dashboard/pages/dashboard-page.tsx` |
| 3 | UX-RD-03 | An empty report shows *Reset filters* when any filter differs from the report's defaults. It clears the address, so the report fills in its defaults again, as when opened from the catalogue (sort and page size go back too). At the defaults the button is not shown. | `reports/pages/report-page.tsx`, i18n |
| 4 | UX-RD-04 | Next to each key figure's name, an ⓘ button ("What Net sales means") opens the figure's definition in the shared `Popover`; Esc or a click elsewhere closes it. The heading keeps its `title` for mouse users. | `dashboard-page.tsx`, i18n `dashboard` (en, bn) |

No API, database or permission change. The report and dashboard requests are unchanged.

### Before / after (counted from the UI code)

| Task | Before | After |
|---|---|---|
| Open a report whose group is not obvious (UX-RD-01) | scan up to 34 cards in 5 groups | type a word, 1 click |
| Top products → full report on the same period and branch (UX-RD-02) | re-enter dates and branch by hand | 1 click |
| Back from an empty report with changed filters (UX-RD-03) | undo each filter | 1 click |
| Read a figure's definition on a phone or by keyboard (UX-RD-04) | not possible | 1 tap / Enter |

No timing measurements were made; no improvement percentages are claimed.

### Tests

New file `features/reports/pages/ux-rd-reports-dashboard.test.tsx` (4 tests):
- catalogue: "reorder" finds *Low stock* by its description and hides the sales group; "DAILY" finds *Daily sales*; "zzz" shows "No report matches “zzz”" and *Clear* brings every report back;
- dashboard opened with October and branch `b-2`: *Full report* links to `sales_by_product` with exactly those `date_from`, `date_to` and `branch_id`;
- *Daily sales* opened on 1–3 November, online only, with no rows: *Reset filters* returns the channel to all and the dates to the defaults, after which the button is gone;
- dashboard: the ⓘ button of *Net sales* opens its definition; Esc closes it.

Run without the fixes (the three page files stashed, tests and i18n kept): all 4 failed (`.claude/reports/uxrd-vitest-without-fix.log`).

No existing test needed a change.

| Check | Result | Log |
|---|---|---|
| Typecheck | exit 0 | `.claude/reports/uxrd-typecheck.log` |
| Lint (oxlint) | exit 0; the same unrelated warning as before (`store-builder/inspector/content-forms.tsx`) | `.claude/reports/uxrd-lint.log` |
| Vitest, new tests | 4 passed | `.claude/reports/uxrd-vitest-new.log` |
| Vitest, `dashboard`, `reports`, `ai` | 93 passed (15 files); baseline 89 (14 files) | `.claude/reports/uxrd-vitest-module.log` |
| Vitest, full suite, `--maxWorkers=4` | 4489 passed, 3 skipped (577 files passed, 1 skipped); exit 0 | `.claude/reports/uxrd-vitest-full.log` |
| Build | exit 0 | `.claude/reports/uxrd-build.log` |
| Responsive and visual check in a real browser | **not done** (no Playwright) | — |

### Known limits

- *Find a report* matches the words as written: "sale" finds "Daily sales", but a spelling variant or a synonym does not.
- The search is cleared when the catalogue is left and opened again.
- *Reset filters* appears only on an empty report; a report with rows is reset by opening it again from the catalogue.

### Please check in the browser

- The *Find a report* box on a phone width, in English and Bangla.
- Dashboard → *Full report* after choosing another period and a branch.
- The ⓘ buttons on the key figures: the popover position near the right edge, and on a phone.
