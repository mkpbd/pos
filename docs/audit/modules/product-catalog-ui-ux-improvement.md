# UI/UX improvement 1: Product & Catalog

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `738e97aa`, same as `main`)
- **Status:** rows 1–7 approved ("yes, implement rows 1–7 with the recommended options") and implemented, frontend only; not committed. Results in section 8. Row 3 was narrowed during the work (see UX-PC-03).
- **Method:**
  - I read every page and the components they use, following each task the way a user does it: find a product, add one, change a price, set up master data, print labels.
  - Click counts come from the UI code (each button, picker or tab a user must use), not from timing a real user.
  - I did not open the pages in a real browser. Playwright is off unless you ask, so the responsive and visual checks in section 6 are not done yet.

## 1. Pages and who uses them

| Page | Route | Who (permission) | Main tasks |
|---|---|---|---|
| Products list | `/products` | `products.view`; editing needs `products.manage` + `products.view_cost` | Find a product, check price and stock, open it, change status, bulk edit, export, import, labels |
| Product editor | `/products/new`, `/products/:id`, `/products/new?copy=` | `products.manage` + `products.view_cost` | Add a product (details, options, price, opening stock, pictures, tracking); later change details, variants, pictures, suppliers, locations, kit, web listing; copy, archive |
| Catalog | `/catalog` (tabs: categories, brands, units, taxes, attributes) | `products.view`; each tab's `*.manage` to change | Keep the master lists that the product form picks from |
| Labels | `/products/labels` | `products.view` | Choose products (one by one, from a document or a category), pick a label size, print |

## 2. What already works well (keep it)

- **Products list.**
  - Search is debounced, and filters, sort and page live in the URL, so Back from a product returns to the same list.
  - The "Clear filters" button appears only when a filter is set.
  - Empty states say why the list is empty and offer the next step.
  - On phones each row becomes two lines (picture, name and Edit; then price, stock and status).
  - Status changes ask first; restore waits per row; bulk select is capped with a visible counter.
- **Product editor.**
  - A sticky bar keeps the name, status and Save in view, and a section menu (`JumpNav`) jumps to each part of a saved product.
  - The cursor starts in Name. A copy's name is selected so it can be typed over.
  - The form warns about an existing product with the same name, SKU or barcode, and about unsaved changes when leaving.
  - Save scrolls to the first error; *Create another* keeps the user in the flow.
  - Unit, brand and category can be added without leaving the form (quick add).
  - Archive asks first.
- **Catalog.** One table pattern for all five lists, with search, a create / edit dialog and delete with a confirm. A record still in use offers *Deactivate* instead.
- **Labels.** Three ways to add products: one by one, from a purchase document, or from a category. The label size and fields are remembered in the browser, there is a page preview, and the limits (999 per item, 2000 in all) are shown before printing.
- **Language and access.** Bangla and English everywhere. Actions are hidden when the user lacks the permission, and the server checks every one of them.

## 3. Usability problems found

### UX-PC-01: Medium. New product: the stock tracking switches come after the cards they control

**Page:** Product editor, new product.

**Card order today:**
1. Details
2. Options
3. Price
4. **Opening stock**
5. Pictures
6. Specifications
7. **Stock tracking**

**Problem.** What *Opening stock* shows depends on the *Stock tracking* switches at the bottom:
- with *Track stock* off, the card is hidden;
- with *Track batches* or *Track serials* on, the card only explains that the stock comes in by receiving.

So a user adding a batch product, a medicine for example:
1. types an opening quantity first;
2. scrolls past pictures and specifications;
3. switches *Track batches* on;
4. and the quantity they typed disappears from a card that is now out of view, above them.

A service product hides the tracking card altogether, which is right, but the user only learns which cards apply at the end.

**Root cause.** The cards were added over time (specifications, for example, in SP1), each placed after the price. The tracking card stayed at the end.

**Proposal.** Put the cards in the order the decisions depend on each other. No field changes.

```
Details: name, description, type, unit, category, brand, tax
Options (variants)
Price
Stock tracking: track stock · batches · serials   ← moved up; hidden for services, as now
Opening stock                                     ← now right after the switches that decide it
Pictures
Specifications
```

**Benefit.** The user sees the effect of each switch at once, directly below it, and never types into a field that a later choice removes. Clicks: unchanged. The scroll back up to check the opening stock card is no longer needed.

### UX-PC-02: Medium. Required fields are not marked

**Pages:** Product editor (new and copy); the Catalog dialogs.

**Problem.**
- In the product form, **Name, Unit, Purchase price and Selling price** are required. The shared `FormField` has no way to show it, so users find out only after pressing *Create*.
- The Catalog dialogs mark nothing either, though the name is required.

**Root cause.** The shared `components/common/form-field.tsx` takes `label`, `error` and `hint`, but has no `required` flag.

**Proposal.**
- Add an optional `required` prop to `FormField`. It shows a "*" after the label and puts `aria-required` on the input, plus a short line at the top of the form: "Fields marked * are required." (English and Bangla).
- *As built:* the "*" sits beside the `<label>`, not inside it, and is hidden from screen readers. The field's accessible name stays "Name", and `aria-required` makes screen readers say "required". A first version put the "*" and a hidden "(required)" inside the label; that changed every field's name to "Name * (required)" and broke 22 existing tests that find fields by name, so it was changed before anything was kept.
- Use it in this module only. Other modules keep their look until their own UI/UX audit adopts it, so nothing changes outside this module.

**Benefit.** Fewer failed first saves; screen readers announce the required fields.

### UX-PC-03: Medium. Saved product: only *Save details* shows unsaved changes; *Save variants* is at the bottom of the grid

**Page:** Product editor, saved product.

**Problem.** Details, variants and the web listing each save separately:
- *Save details* sits in the sticky bar;
- *Save variants* sits in the variant table's own save bar, which sticks to the bottom of the screen while the table has changes and is in view;
- the web listing has its own Save.

The sticky bar says "Unsaved changes" **only** when the details changed. A user who changes three selling prices in the variant table, then scrolls up to the details, sees *Save details* greyed out and no unsaved notice in the bar: the table's save bar has scrolled away with the table. If they leave, the leave warning catches it, but the page itself never told them what was still unsaved.

**Correction (found while implementing).** The first version of this finding said *Save variants* sits at the bottom of a long table and proposed a second Save above it. That was wrong: the table's save bar is already `sticky bottom-0` while the table has changes (`variant-grid.tsx`). The second Save was dropped. The remaining gap is the bar's notice.

**Root cause.** `ProductForm` already knows that other sections are unsaved (`othersUnsaved`), but uses it only for the leave guard, not for the notice in the bar.

**Proposal (as approved, without the dropped second Save).**
- The bar's notice names every part with unsaved changes, each as a link that jumps to that part, for example "Unsaved changes: Details · Selling · Variants & stock · Online store".
- Nothing saves by itself. Each part still saves with its own button, because prices and stock must never change silently.

**Before / after** (a selling price changed in the table, then the user scrolls up to the details):

| | Before | After |
|---|---|---|
| Unsaved notice in the bar | none (only details changes were named) | "Unsaved changes: Variants & stock" (each unsaved part by name) |
| Getting back to the unsaved part | scroll down to the table | 1 click on *Variants & stock* in the bar |
| Clicks to save | 1 (*Save variants*) | 1 (*Save variants*): unchanged; the benefit is the notice and the jump, not fewer clicks |

### UX-PC-04: Medium. You can't print labels for the products you ticked in the list

**Pages:** Products list → Labels.

**Problem.**
- The list lets editors tick products for *Edit selected* and *AI drafts*, but not for labels.
- *Print labels* in the header opens an empty Labels page. The user then adds each product again with the product picker: click the picker, type, choose.
- Users with only `products.view`, the ones who print labels, get no tick boxes at all.

**Root cause.** The selection bar was built for bulk editing (SC10) and AI drafts (AI2a). The Labels page takes products only from its own picker, the URL (`?variant_ids=`, used by the editor's button) or a document / category.

**Proposal.**
- Tick boxes are shown to anyone who may print labels (`products.view`).
- The selection bar gets **Print labels**. It opens the Labels page with every variant of the ticked products, passed in the page's navigation state, not the URL, because 500 products would make too long an address.
- The Labels page accepts that state next to its current sources.
- *Edit selected* and *AI drafts* keep their permissions.
- No API change: the Labels page already loads label data in chunks.

**Before / after** (labels for 5 products found by a search):

| | Before | After |
|---|---|---|
| Steps | *Print labels* → then per product: open picker, type, choose (3 × 5) → *Print* | tick 5 → *Print labels* → *Print* |
| Actions | 1 + 15 + 1 = **17** | 5 + 1 + 1 = **7** |

### UX-PC-05: Low. The *Details* card mixes what a product *is* with how it may be *sold*

**Page:** Product editor (new and saved).

**Problem.** One card of ten fields holds:
- identity: name, description, type, unit, category, brand;
- selling rules: tax, maximum item discount, *Active*, *Price is entered at the till*.

The two switches sit at the bottom of a two-column grid, which is easy to miss, and *Active* is the one most often needed after creating.

**Proposal.** Split it into two cards, with the same fields in the same order and nothing hidden:
- **Details:** name, description, type, unit, category, brand.
- **Selling:** tax, max. item discount, Active, open price.

The section menu gets *Selling*.

**Benefit.** Identity and selling rules are each found where expected. Clicks: unchanged.

### UX-PC-06: Low. Catalog: an empty list has no *Add* button, and the row icons have no visible name

**Page:** Catalog (all five tabs).

**Problem.**
- When a list is empty ("No brands yet"), the only *New* button is above the table. The empty state itself offers nothing.
- Edit and Delete are icon-only buttons. They have screen-reader names but no tooltip, so a mouse user must guess which icon does what.

**Proposal.**
- The empty state gets the *New …* button (for users who may manage that list).
- The icon buttons get the same text as a tooltip (`title`).

### UX-PC-07: Low. Labels: a hand-built list is lost without warning

**Page:** Labels.

**Problem.** The chosen items (with their quantities) exist only on the page. Clicking a menu link or Back drops them silently. Settings are remembered, the list is not.

**Proposal.**
- Use the shared `UnsavedGuard` while the list holds items that have **not been printed yet**. After printing, leaving is silent again, so it never nags after the job is done.
- Kept in memory only; no storage of the list.

## 4. Considered and not proposed

- **Product counts in the Catalog tables** (how many products use a category or brand). Useful before deleting, but it needs a new field in the catalog API. The in-use refusal already offers *Deactivate* (audit PC-05). I'll propose it only if you want an API change.
- **Configurable columns on the Products list.** The list already hides columns by screen width (category from `lg`, variants from `xl`), and keeps 6 columns on desktop. A column picker would add a control without clear daily benefit.
- **Auto-save of product details or prices.** Rejected: prices and stock must never change without an explicit Save.
- **Keyboard shortcut for Save (Ctrl+S).** The other forms in the app have none. It belongs in the cross-module design-system review, not one module.

## 5. Proposed fix plan (for approval)

| Row | Item | Change | Files (planned) | API / DB |
|---|---|---|---|---|
| 1 | UX-PC-01 | New product: *Stock tracking* card moved above *Opening stock* | `product-editor-page.tsx` | None |
| 2 | UX-PC-02 | `FormField` gets an optional `required` marker; used in the product form and the Catalog dialogs | `components/common/form-field.tsx`, `product-editor-page.tsx`, `variant-fields.tsx`, `catalog-record-dialog.tsx`, i18n en/bn | None |
| 3 | UX-PC-03 | The sticky bar names each unsaved part with a jump link (the second Save above the table was dropped, see UX-PC-03) | `product-editor-page.tsx`, i18n | None |
| 4 | UX-PC-04 | List selection for label printers; *Print labels* for the ticked products; Labels page accepts them | `products-page.tsx`, `labels-page.tsx`, i18n | None |
| 5 | UX-PC-05 | *Details* split into *Details* and *Selling* | `product-editor-page.tsx`, i18n | None |
| 6 | UX-PC-06 | Catalog: *New …* in empty states; tooltips on the row icons | `catalog-page.tsx`, i18n | None |
| 7 | UX-PC-07 | Labels: leave warning while unprinted items are listed | `labels-page.tsx` | None |

**Every row:**
- Frontend only. No backend, API or database change; existing permissions and server checks stay as they are.
- New or updated vitest tests for each row, plus typecheck, lint, the full vitest suite and the build.

## 6. Baseline and verification

| Check | Result | Log |
|---|---|---|
| Vitest `features/products`, `features/catalog`, `features/labels` (before any change) | 139 passed (16 files) | `.claude/reports/uxpc-baseline-vitest.log` |
| Responsive (phone, tablet, desktop) and visual check in a real browser | **not done**: needs Playwright or a manual check | — |

## 7. Decisions

1. Rows: all seven approved with the recommended options.
2. Playwright: not approved, so the responsive and visual checks stay **not done**. Please check in the browser (section 8 lists what to look at).
3. Shared required marker: other modules adopt it only in their own UI/UX audits (recommended option).

## 8. Implementation results

### What changed, per row

| Row | Item | As built | Files |
|---|---|---|---|
| 1 | UX-PC-01 | New product card order: Details, Selling, Options, Price, **Stock tracking**, **Opening stock**, Pictures, Specifications. A saved product shows Details, Selling, Stock tracking, then its sections. | `product-editor-page.tsx` |
| 2 | UX-PC-02 | `FormField` `required` prop: "*" beside the label (hidden from screen readers), `aria-required` on the input. Used for Name, Unit (on the select itself, because it is wrapped), Cost price, Selling price, and the required text fields of every Catalog dialog. Note line at the top of the product form and of those dialogs. | `components/common/form-field.tsx`, `product-editor-page.tsx`, `variant-fields.tsx`, `catalog-record-dialog.tsx`, i18n `common` |
| 3 | UX-PC-03 | Saved product: a status line under the bar, "Unsaved changes:" then one link per unsaved part (Details, Selling, Stock tracking, Variants & stock, Online store), in page order; each jumps to its part. It shows on phones too (the old notice was hidden below `md`). The leave warning works as before. | `product-editor-page.tsx`, i18n `products` |
| 4 | UX-PC-04 | Tick boxes for every user of the list (`products.view`), not for archived products. *Print labels* in the selection bar sends every variant id of the ticked products in the navigation state; the Labels page loads them (in chunks of 100, as before). Selection cap: 500 for product editors, 200 otherwise (unchanged caps). | `products-page.tsx`, `labels-page.tsx`, i18n `products` |
| 5 | UX-PC-05 | *Selling* card (tax, max. item discount, Active, open price) after *Details*; *Selling* added to the section menu. | `product-editor-page.tsx`, i18n `products` |
| 6 | UX-PC-06 | *New …* button in each empty Catalog list for users who may manage it; `title` tooltips on the Edit and Delete icons. | `catalog-page.tsx` |
| 7 | UX-PC-07 | `UnsavedGuard` while the list has items not yet printed, with its own text ("Leave without printing?"). After printing it is silent until the list changes again. `UnsavedGuard` got optional `title` / `description` props; its other users are unchanged. | `labels-page.tsx`, `components/common/unsaved-guard.tsx`, i18n `labels` |

No API, database, permission or business-logic change. Nothing saves automatically.

### Before / after (counted from the UI code)

| Task | Before | After |
|---|---|---|
| Labels for 5 products found by a search (UX-PC-04) | 17 actions | 7 actions |
| Opening stock for a batch product (UX-PC-01) | type quantity, scroll down past 2 cards to the switches, the quantity vanishes above | switch first, the card right below shows the result |
| Find what is still unsaved on a saved product (UX-PC-03) | only details changes were named | every unsaved part named, 1 click to reach it |
| First record in an empty Catalog list (UX-PC-06) | button above the empty message | button also in the empty message |

No timing measurements were made; no improvement percentages are claimed.

### Tests

New file `features/products/pages/ux-pc-product-catalog.test.tsx` (5 tests): card order, required markers and the Selling card (rows 1, 2, 5); the unsaved-parts links and their jump (row 3); ticking for a view-only user, labels loaded from the navigation state, leave warning before and silence after printing (rows 4, 7); empty-state button, tooltips and the dialog's required marker, and no button for read-only users (row 6).

Existing tests changed because the behaviour changed on purpose:
- `product-editor-page.test.tsx`: the section menu now lists *Selling*.
- `ai-help-page.test.tsx`: "has no selection without AI" became "offers no AI drafts without AI; the selection is for labels only", since tick boxes now show for labels.

| Check | Result | Log |
|---|---|---|
| Typecheck (`npm run typecheck`) | exit 0 | `.claude/reports/uxpc-typecheck.log` |
| Lint (`npm run lint`, oxlint) | exit 0; 1 warning in an unrelated file (`store-builder/inspector/content-forms.tsx`), there before | `.claude/reports/uxpc-lint.log` |
| Vitest, new tests | 5 passed | `.claude/reports/uxpc-vitest-new.log` |
| Vitest, products / catalog / labels / common components (before the test updates) | 161 passed, 1 failed: the section menu test, which expected no *Selling*; updated, and covered again by the full suite below | `.claude/reports/uxpc-vitest-2.log` |
| Vitest, full suite | 4438 passed, 3 skipped (569 files passed, 1 skipped); exit 0 | `.claude/reports/uxpc-vitest-full.log` |
| Build (`npm run build`) | exit 0 | `.claude/reports/uxpc-build.log` |
| Responsive and visual check in a real browser | **not done** (no Playwright) | — |

### Please check in the browser

- Product editor on a phone: the "Unsaved changes" line under the bar wraps cleanly with three or more links.
- The "*" beside the labels lines up in the two-column grid, in English and Bangla.
- Products list on a phone: the tick box column for a view-only user.
