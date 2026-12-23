# Page builder — completed in this effort

## PB1 — Duplicate page (2026-12-23)

- Start screen rows for the home page, campaign pages and content page designs have a **Duplicate** (copy icon) action for people with `storefront.manage`.
- The dialog suggests `Name (copy)` and `/p/<address>-copy`; the address is checked as for a new campaign page.
- The copy is a new, unpublished campaign page made from the source's current draft; the editor opens on it. The source and its live version do not change.
- A/B tests in the copy start as drafts; custom HTML is left out for people without "Edit custom HTML"; anything a campaign page cannot hold is left out. The success message says how many items were left out.
- API: `POST /api/v1/storefront/builder/documents/{id}/duplicate` (see [technical-solution-design.md](technical-solution-design.md)); new error code `NOT_COPYABLE` with English and Bangla messages.

Earlier builder phases (B1–B24d) are listed in [STORE_BUILDER_PLAN.md](../ecommerce/STORE_BUILDER_PLAN.md).
