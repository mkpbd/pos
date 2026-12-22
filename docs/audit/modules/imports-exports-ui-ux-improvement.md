# UI/UX improvement 15: Imports & Exports

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `3d26464a`)
- **Status:** row 1 approved ("yes, implement row 1 with the recommended option") and implemented; checks in section 8.
- **Scope of this pass.**
  - Imports: history, the three-step wizard (type → template → upload), one import (checking, ready, importing, finished, failed, cancelled) and its errors.
  - Exports: the shared *Export* menu (used in 42 feature files), and the list catalogue behind it.

  The work these pages are used for: **pick what to import → fill the template → upload → read the check → run it → fix the rejected rows**, and **download any list as filtered**.
- **Method:**
  - I counted, per file, the shared helpers the 5 non-test files of `imports` and `exports` (plus `components/common/export-menu.tsx`) use.
  - I read the whole import page file (605 lines) and the *Export* menu, and checked on the server (`ImportFileInspector`) how a file with the wrong columns is handled.
  - Click counts come from the UI code. No real browser (no Playwright without your go-ahead), so responsive and visual checks are "not done".

## 1. Pages and who uses them

| Page | Route | Permission | Used for |
|---|---|---|---|
| Import history | `/imports` | any import permission | past imports, filtered by type and status |
| New import | `/imports/new?type=` | any import permission | choose type, template, upload |
| One import | `/imports/:id` | any import permission (run: the type's own) | check result, run, cancel, errors |
| *Export* menu | list screens (42 feature files) | the list's own | Excel / CSV / PDF of all matching rows |

## 2. What already works well (keep it)

- **Nothing changes data without a check and a confirm.** An upload is only checked; the result shows *new / updated / skipped / with errors*, and *Import N rows* asks again with those counts (and a stock warning for opening stock). Cancel asks too.
- **Wrong files are stopped early.** Missing, unknown or duplicate columns are rejected at upload with the column names listed; a sheet for another type cannot be imported by mistake.
- **Errors are actionable:** a row / column / problem table and a CSV of the rejected rows to fix and re-upload.
- **The wizard explains itself:** each type's purpose, Excel and CSV templates, a column table with required / optional, examples and help.
- **Filters and page live in the address**, so coming back from an import keeps them (IE-03).
- **The *Export* menu** says it exports every matching row, keeps the list's filters, is off with a reason when the list is empty, shows *Exporting…* and stops a download when the page is left.
- **Progress** while importing has an accessible progress bar; finished imports refresh the lists they changed.

## 3. Usability problems found

### UX-IE-01: Low. Import history says "No imports yet" when a filter finds nothing

**Where:** import history.

**Problem.**
- With a type or status filter that matches nothing (for example *Failed*), the page shows "No imports yet · Upload a spreadsheet to add many records at once" and *Start an import*, as if the shop had never imported anything.
- The other lists reviewed in modules 10–14 already say "No … match these filters".

**Proposal.**
- With a filter set: "No imports match these filters", without the setup hint. *Start an import* stays in the page header.

| | Before | After |
|---|---|---|
| A filter with no result | "No imports yet" + hint + *Start an import* | "No imports match these filters" |

## 4. Considered but not proposed

- **Clearing the chosen file when the import type changes.** A file picked for one type and uploaded as another is rejected at upload with its wrong columns named, so nothing is imported by mistake; clearing it would make the user pick the file again when they only corrected the type.
- **Turning *Update existing records* off by default.** Nothing is updated before the check shows how many records would change and the user confirms that number.
- **A leave guard on the wizard.** The only input is a file, picked again in one step; an upload already made is kept in the history.
- **Required marks.** The wizard has one input (the file), and the column table already marks required columns.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | Files | Risk |
|---|---|---|---|---|
| 1 | UX-IE-01 | "no match" empty state when a filter is set | `imports/pages/import-pages.tsx`, i18n `imports` (en, bn) | low |

Frontend only: no API, database, permission or import logic change. The row gets a test; the existing tests must stay green.

This module had one finding; the import flow was already reviewed for safety in the earlier audit (IE-01 – IE-04).

## 6. Baseline and verification

- Baseline before any change: `features/imports`, `exports`: **6 test files, 66 tests passed** (`.claude/reports/uxie-baseline-vitest.log`, HEAD `3d26464a`).
- Planned checks after the change:
  - typecheck, lint, build;
  - the new test, and the same test with the fix removed (it must fail);
  - the module tests and the full Vitest suite (`--maxWorkers=4`).

  Browser checks: not done unless you ask (no Playwright).

## 7. Decisions taken while implementing

- **Empty state (UX-IE-01).** With a type or status filter set, the history shows "No imports match these filters" with no hint and no button; *New import* stays in the page header. Without a filter, the existing "No imports yet", its hint and *Start an import* are unchanged.
- New key `imports.noMatch` (English and Bangla).
- **Not changed:** any API, payload, permission or import logic.

## 8. Results and checks

Files changed:
- `frontend/src/features/imports/pages/import-pages.tsx`;
- `frontend/src/i18n/{en,bn}/imports.ts` (1 key each);
- new test `frontend/src/features/imports/ux-ie-imports.test.tsx` (2 tests).

| Finding | Before | After (as built) |
|---|---|---|
| UX-IE-01 | a filter with no result says "No imports yet" + hint + *Start an import* | "No imports match these filters" |

Checks run (logs in `.claude/reports/`):

| Check | Result | Log |
|---|---|---|
| `npm run typecheck` | exit 0 | `uxie-typecheck.log` |
| `npm run lint` | exit 0 (one older warning in `store-builder`, not this change) | `uxie-lint.log` |
| `npm run build` | exit 0 | `uxie-build.log` |
| new tests | 2 passed | `uxie-vitest-new.log` |
| new tests, fix stashed | the filtered test failed; the unfiltered one passed (as it should) | `uxie-vitest-without-fix.log` |
| module tests | 7 files, 68 passed (baseline 6 files, 66) | `uxie-vitest-module.log` |
| full Vitest `--maxWorkers=4` | 583 files passed, 1 skipped; 4526 tests passed, 3 skipped (module 14: 4524) | `uxie-vitest-full.log` |

Not done: real-browser and responsive checks (no Playwright without your go-ahead).
