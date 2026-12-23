# Page builder — feature gap analysis (2026-12-23)

Only gaps verified in code are listed. Everything else in the brief already exists ([existing-feature-inventory.md](existing-feature-inventory.md)).

| # | Gap | Evidence | Priority | Decision |
|---|---|---|---|---|
| G1 | **No "Duplicate page".** The only ways to copy a page were export → import, or save as template → new page from template. | No `documents/{id}/duplicate` route; start-screen rows had edit / view / delete only. | P1 | **Done in PB1.** |
| G2 | **Bangla-first inspector (B24e).** For Bangla-default shops the main fields still edit English; Bangla sits in a secondary box. | `inspector/fields.tsx`; open item in STORE_BUILDER_PLAN §B24d. | P1 | **Done in PB2** (frontend only; server base-text rules kept). |
| G3 | **Published versions are never pruned.** Every publish adds a full snapshot; checkpoints are capped at 20, versions are not. | `BuilderCheckpoints::MAX_CHECKPOINTS`; no pruning for `kind = version`. | P2 | **Done in PB4** (owner decision: keep newest 50 + named + live; measured 53 versions / 88 kB locally). |
| G4 | **No right-click menu** on the canvas or the layers tree. | No `contextmenu` handler in `store-builder` or `storefront/builder`. Mini toolbar ⋯ and layer row actions cover the same actions. | P2 | **Done in PB3** (canvas + Layers + menu key; one additive canvas message). |
| G5 | **SEO: no custom canonical or `nofollow`.** | `inspector/seo-panel-model.ts` has title, description, image, `noindex`. Canonical is automatic. | P2 | **Done in PB5** (preferred address: full URL or `/` path; nofollow switch; server and SPA head). |
| G6 | **Media library has no folders.** | `media` table has no folder column; search by name / alt exists. | P2 | **Done in MF1** (Media module: one level of folders, move, picker filter). |
| G7 | **Quick editor repeats the desktop publish orchestration.** | Noted as follow-up in STORE_BUILDER_PLAN §B24d. | P2 (debt) | Extract a shared hook when either side changes next. |
| G8 | Popups and global sections cannot be duplicated from their lists. | Only templates and (now) pages have duplicate. | P2 | **Popups done in PB6.** Global sections still open (same pattern if asked). |

Not gaps (intentional):

- **File-upload form field** — left out on purpose (anonymous uploads to the store's storage are a security and storage risk).
- **Real-time co-editing** — the lock + presence + comments model is deliberate; it avoids merge conflicts on structured JSON.
- **Meta keywords** — ignored by search engines.
- **Arbitrary page scripts** — refused by design; custom HTML is sanitized and permission-gated.
