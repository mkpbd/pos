# Page builder — current architecture audit (PB0, 2026-12-23)

Scope: the visual **Store builder** (admin: Online store → Page builder, `/storefront/pages` and `/storefront/builder/:id`). The CMS content-page editor (`frontend/src/features/content`, rich text) is a separate tool; a content page can be "designed with the builder" (document key `cms:<page id>`).

Method: code read with targeted searches, plus a test baseline run on 2026-12-23 before any change:

- frontend `vitest` over `store-builder`, `storefront/builder` and `content`: **1439 passed, 3 skipped, 0 failed**;
- backend `php artisan test --filter='Builder|StoreBuilder|Homepage'` on `pos_test` (PostgreSQL): **688 passed, 0 failed**.

The design history (B1–B24d) is in [STORE_BUILDER_PLAN.md](../ecommerce/STORE_BUILDER_PLAN.md); the last ease-of-use analysis is `.claude/reports/page-builder-ease-analysis.md`. This audit does not repeat them.

## 1. Shape

| Layer | Where | Notes |
|---|---|---|
| Document model | `builder_documents` (draft JSON + `draft_revision`), `builder_versions` (immutable snapshots, kinds `version` / `checkpoint`) | Draft ≠ live. Publish snapshots the draft; the store reads only published versions. |
| Schema / validation | `backend/app/Modules/Storefront/Domain/Builder/` — `BuilderDocumentSchema`, `ElementRegistry`, `StyleSchema`, `*ElementProps` | Structured JSON, never page HTML. Every save, restore and publish is validated server-side. |
| Use cases | `Application/Builder/` — `ManageBuilderDocuments` (create, save draft, publish, discard, restore, rename, delete), `Publishing/*`, `Templates/*`, `Portability/*` (export / import), `Collaboration/*`, `Wizard/*` | All writes in `DB::transaction`, row lock (`lockForUpdate`), audited through `AuditTrail`. |
| HTTP | `Presentation/Routes/api.php` (`/api/v1/storefront/builder/*`), `BuilderDocumentController` and 12 more builder controllers | Thin; `ApiResponse::*`; permissions `storefront.view`, `storefront.manage`, `storefront.publish`, `storefront.custom_html`, `storefront.custom_css`. |
| Renderer | `frontend/src/storefront/builder/` (`registry.ts`, `page-renderer.tsx`, `compile-styles.ts`, `elements/`) | One renderer for the live store and the canvas. |
| Editor | `frontend/src/features/store-builder/` (≈296 source files, 139 test files) | Canvas is an iframe running the real storefront; `postMessage` protocol (`canvas/protocol.ts`). |
| Start screen | `features/store-builder/pages/pages-page.tsx` and siblings | Groups: your pages, store pages, header & footer, global sections, shop pages, popups. |

## 2. Data (PostgreSQL)

Builder tables (all organization-owned, `BelongsToOrganization` scope): `builder_documents`, `builder_versions`, `builder_templates`, `builder_schedules`, `builder_reviews`, `builder_preview_links`, `builder_comments`, `builder_edit_sessions`, `builder_form_submissions`. Media references go through the Media module (`media` table, `alt` column, `MediaUsage` for in-use checks). Banners, menus and CMS pages are reused, not copied.

Retention: named and automatic checkpoints are capped at 20 per document (`BuilderCheckpoints::MAX_CHECKPOINTS`, oldest unnamed pruned); targeted zone/layout versions at 100 per store. **Published versions are not pruned** (see pending improvements).

## 3. Save, concurrency and safety (verified in code)

- Autosave 1.5 s after the last change (`autosave.ts`), one request at a time with the last server revision. 409 `DRAFT_CONFLICT` → user chooses theirs / mine; 422 → per-node errors; 5xx / offline → exponential retry 2–30 s; 423 `DOCUMENT_LOCKED` → read-only.
- Edit lock + presence (`BuilderEditLock`, `builder_edit_sessions`); request / take over.
- `beforeunload` and router blocker warn about unsaved changes.
- Custom HTML is sanitized server-side and needs `storefront.custom_html` to add or change (`assertCustomHtmlUnchanged`); cart / checkout templates refuse HTML, video, maps, forms and A/B tests (`safePageErrors`).
- Media: deleting a picture in use is refused (`DeleteMedia`, `IN_USE`); replacing asks for confirmation with the places it is used.

## 4. Conclusion

The architecture already meets the brief's technical requirements (consistent schema, draft/live separation, server validation, sanitizing, concurrency control, backward-compatible normalizers, per-feature bundle budget). No rewrite or new library is justified. Remaining work is a short list of feature gaps — see [feature-gap-analysis.md](feature-gap-analysis.md).
