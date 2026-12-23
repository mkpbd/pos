# Page builder — technical solution design (2026-12-23)

## PB1 — Duplicate page

**Endpoint.** `POST /api/v1/storefront/builder/documents/{document}/duplicate`, permission `storefront.manage` (route group), body `{title: string ≤ 160, key: "landing:<2–60 a-z0-9->"}` (`landing:home` refused). → `201 {document: summary, dropped_elements: [{type, count}]}`. Errors: 422 `NOT_COPYABLE` (source is not the home page, a campaign page or a content page design), 409 `DOCUMENT_EXISTS` (address taken), 422 validation, 403 without `storefront.manage`, 404 for another organization's document (tenant scope on route-model binding).

**Use case.** `Application/Builder/DuplicateBuilderPage` reads the source's current draft (no lock: read only, source never written) and:

1. resets A/B tests to drafts (`Experiments::MANAGED` fields: status `draft`, dates and winner null) — same rule as import;
2. removes `custom_html` elements when the user lacks `storefront.custom_html` (`PortableRefs::removeElementType`) — same rule as import and templates;
3. fits the content to the campaign-page context with `ImportBuilderDocument::fit` (drops nodes the page checks refuse, e.g. parts only a content page may hold) and counts what was dropped;
4. creates the page through `ManageBuilderDocuments::create($attributes, $content)` — the existing path, so the content is validated (`PrepareBuilderContent`), the address uniqueness is checked under `lockForUpdate` in one transaction, and the creation is audited (`storefront.builder_created`, `from: copy`, new `source_id`).

The copy is never published: `published_version_id` stays null, revision 0. Node ids are copied as they are: they only need to be unique within a document, and form submissions are keyed by `(document_id, element_id)`.

**Why not reuse export / import?** Import re-maps every reference by name and re-uploads pictures; inside one store that is unnecessary work and could create duplicate banners or media. The same-store copy keeps references as they are.

**Frontend.** `useDuplicateDocumentMutation` (invalidates the documents list), `DuplicatePageDialog` (form keyed by source so it resets; client checks reuse `slugProblemKey`; server 409 shown inline; dropped items reported in the success toast), `DuplicateButton` shared by `PageRow` (home, campaign) and `CmsPagesCard` rows. Permission: shown only with `storefront.manage`; the backend enforces it.

**Compatibility.** Additive route and error code; no schema change; existing endpoints and payloads unchanged except the audit's new optional `source_id`.
