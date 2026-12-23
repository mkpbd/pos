# Page builder — testing report (2026-12-23)

All runs on the Windows dev box. The backend ran on PostgreSQL `pos_test`, not SQLite. Nothing was tested in a real browser: no Playwright run, which is the project's default.

## Baseline (before any change)

| Suite | Result |
|---|---|
| Frontend vitest: `src/features/store-builder`, `src/storefront/builder`, `src/features/content` | 1439 passed, 3 skipped, 0 failed |
| Backend: `php artisan test --filter='Builder\|StoreBuilder\|Homepage'` (Storefront) | 688 passed, 0 failed (56 291 assertions) |

## After PB1

| Check | Result |
|---|---|
| `BuilderDuplicatePagePb1Test` (new): copy is unpublished and the source is unchanged (draft, revision, live version), audit `from: copy` + `source_id`; home with a running A/B test → copy's test is a draft and the source keeps running; custom HTML kept for the admin and left out (counted) for staff without the permission; header refused (`NOT_COPYABLE`), taken address 409, `landing:home` / `home` / bad slug / missing title 422; view-only user 403; another organization 404 | 5 passed (71 assertions) |
| Backend builder regression (same filter + PB1) | 693 passed, 0 failed (56 362 assertions) |
| `duplicate-page-dialog.test.tsx` (new): suggested name and address, request body, the editor opens on the copy; home page duplicate, inline 409, empty-address check with no request, "left out" message; viewers see no button; address helper | 4 passed |
| Frontend vitest: builder + storefront builder + content + i18n (with the error-code snapshot updated for `NOT_COPYABLE`) | 1460 passed, 3 skipped, 0 failed |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 (no warnings in changed files) · 0 |
| `vendor/bin/pint` on changed PHP | passed |

## What the tests check

The backend tests read the stored document back through the API. They check the copied draft content and revision, that the source is unchanged, and the audit row in `audit_logs`, so the check covers what is actually saved, not just what the screen shows.
