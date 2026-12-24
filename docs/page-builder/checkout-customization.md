# Checkout customization in the page builder (CB1–CB3, 2026-12-24)

The existing builder and the existing checkout are extended; neither is replaced. Until someone publishes a checkout design made of parts, `/checkout` draws exactly what it drew before.

## 1. Audit: what was there

- **Page builder** (`frontend/src/features/store-builder`, `Storefront` module): canvas selection, inline text, drag and drop, resize, duplicate, delete, Layers, undo, autosave, page check, preview, publish / unpublish / publish later, versions with restore, Bangla texts, per-device styles.
- **Checkout design** (`template:checkout`, B23c): one element, `checkout_body`, held the whole form. Its look could be changed (CX2, CF3), but its blocks could not be moved, sized or styled one by one.
- **Fields**: required / optional / hidden standard fields, their names (CF2) and up to 10 own fields (CF1) are store settings in Settings → Checkout. They apply at once and are not part of a design.
- **Order placement** (`Orders`): server-side preview, totals, tax, discounts, coupon, stock, payment and idempotency. Not changed.

## 2. Capability report

| Area | Before | Now |
|---|---|---|
| Input fields | Names and required / optional in the store settings; one input style for the whole form | Order, width (computer and phone), name, example and help text of each standard field; e-mail, division and postcode can be left out; own inputs anywhere (text, e-mail, mobile, number, date, time, drop-down, drop-down with search, radio, checkbox, several checkboxes, hidden value, label text), by themselves or inside a card between its fields |
| Textarea | Order note only | Own long-text inputs with shortest / longest answer |
| Cards | One card look for all blocks | Each part has its own box, background, border, corners, shadow and spacing (Style tab) |
| Columns | Fixed two columns | Any columns and rows of the builder; widths per device |
| Sections | One section | Parts can sit in several sections, between any elements a checkout design may hold |
| Buttons | Standard button | Words, size, width and place, colours of the order button |
| Business components | One block | Contact, address, delivery, payment, more details, order note, summary, order button as separate parts, all on the one real checkout form |
| Responsive design | Whole block only | Per-device style and column widths for each part; "First on phones" for the summary |
| Save / publish | Draft, autosave, preview, publish, versions | The same, with checks that a design made of parts can still take orders |

## 3. How it works

- **Parts** (group *Checkout parts*, only in the checkout design): `checkout_contact`, `checkout_address`, `checkout_delivery`, `checkout_payment`, `checkout_extra` (the settings' own fields), `checkout_notes`, `checkout_summary`, `checkout_submit`, `checkout_field` (an own input, at most 20).
- **From the old form to parts**: select the checkout form → *Edit each part separately*. The look is kept and one undo brings the form back. A design holds the whole form or parts, never both.
- **Straight from the page (CB4)**: click the form, then a field or card in it: the form opens into its parts at that field. Adding an input field or a part from the Add panel opens it too.
- **Own inputs in a card (CB4)**: `place` names the spot (at the start, after a standard field, at the end). A part is on the page once, so the place also says whose card it is, and the input stays with it wherever the card moves. The input is one element of the page; the page renderer hands it to its part to draw. In the address card it shows under the choices when a saved address or pickup hides the address fields, so a required answer is always asked for.
- **Removing a field (CB4)**: own inputs are deleted. E-mail, division and postcode are left out and can be put back. The other standard fields are locked: an order needs them.
- **One form**: `CheckoutPartsProvider` runs `useCheckoutForm`, the same hook the standard page uses, once around the page. Parts only draw their piece of it, so there are no second calculations or requests.
- **Fallback**: if a published design lacks a part an order needs, the store shows the standard checkout.

### What protects orders

- Contact, address, delivery, payment, summary and order button must each be on the page once and show to everyone. Publishing is refused otherwise (`TEMPLATE_CORE_MISSING`, `TEMPLATE_CORE_CONDITIONAL`), and the page check says it before.
- `checkout_extra` and required own inputs must also show to everyone.
- A design cannot leave out a field the store settings require.
- The form and its parts together, or a part twice, cannot be saved (`DOCUMENT_INVALID` with `CHECKOUT_PARTS_MIXED` / `TEMPLATE_CORE_DUPLICATE`).
- Code, embeds, other forms, global sections and A/B tests stay off the checkout, as before.

### Own inputs

- The order request carries `checkout_design: {version, fields: {<element id>: value}}`.
- The server reads the **published** design (`CheckoutDesignFields`), checks each answer against it, and keeps the answers in the order's existing `custom_fields`. They show on the web order page and its prints like the settings' own fields.
- Hidden and read-only values are taken from the published design, never from the browser.
- Required inputs are enforced only when the shopper filled in the version that is online now. Someone who had the page open while a new version was published can still order.

## 4. Data

No database change and no SQL script. Answers use `orders.custom_fields` (CF1). Removing a part or an input from a design does not touch orders already placed.

## 5. Not offered, on purpose

- **Password inputs**: answers are kept readable on the order.
- **File uploads**: the checkout is open to guests; uploads need their own storage, checks and clean-up.
- **Own code, custom events or formulas**: the checkout is where shoppers pay. Totals come only from the server.
- **Billing address**: the store has one address per order; there is no billing address to show.
- **Required / optional for standard fields** stays in Settings → Checkout and applies at once, because staff orders and the server use the same rule.

## 6. Files

- Server: `Storefront/Domain/Builder/{ElementRegistry,CheckoutElementProps,BuilderDocumentSchema}.php`, `Storefront/Application/Queries/CheckoutDesignFields.php`, `Orders/.../StoreCheckoutController.php`.
- Store: `frontend/src/storefront/checkout/{use-checkout-form.ts,checkout-parts-provider.tsx,checkout-parts.tsx,own-field-input.tsx,search-select.tsx}`, `frontend/src/storefront/builder/templates/checkout-parts.ts`.
- Editor: `frontend/src/features/store-builder/checkout-parts-edit.ts`, `checkout-fields-edit.ts` (places, moves, opening the form at a field), `drop-targets.ts`, `inspector/checkout-forms.tsx`, `inspector/checkout-model.ts`.

## 7. Tests

- Server: `BuilderCheckoutPartsSchemaTest`, `CheckoutDesignPartsTest` (publishing rules, answers, version rule, other organizations).
- Store: `storefront-checkout-parts.test.tsx` (drawing, ordering, own inputs, fallback, canvas).
- Editor: `checkout-fields-edit.test.ts` (places, moves, drops, opening the form), `checkout-parts-editor.test.tsx` (taking the form apart, what a design may hold, page check, forms).
