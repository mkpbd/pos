# Page builder — completed in this effort

## PP2 — Blog post and "page not found" parts, finishing touches (2026-12-26)

- A second click on a block of the whole post or message opens it into parts at that block (`data-builder-item` marks on the canvas only; `OPENS_INTO_PARTS` in `editor.tsx`).
- **Add it** in Check page puts a missing part back in the standard page's order (`naturalPartTarget` in `page-parts-edit.ts`).
- The room the whole kept is added to the main part's own look as well (`withRoom`); own padding wins.

## PP1 — The blog post page and the "page not found" page, part by part (2026-12-25)

- A blog post design can hold six parts instead of the one post: title and details, cover picture, post text, share buttons, category and next posts, related posts. A "page not found" design can hold three instead of the one message: heading and message, search, buttons to the shop and home. Each can be moved, styled, deleted and added again; "Edit each part separately" opens the whole into them, keeping its own words and their Bangla.
- Post text / heading and message is required to publish. Post parts read the post the page loaded; a part with nothing to show for a post draws nothing.
- No database change; `blog_post_body`, `not_found_message` and the standard pages still work as before. Rules: `ElementRegistry::POST`, `::NOT_FOUND`, `PagePartsElementProps`; storefront `blog/post-parts.tsx`, `builder/elements/page-parts.tsx`, `builder/templates/page-parts.ts`; editor `page-parts-edit.ts`, `inspector/page-parts-forms.tsx`.

## LP1 — Shop, category, brand and search pages, part by part (2026-12-25)

- A listing page design can hold four parts instead of the one product listing: page header, filters, sort and count bar, products. Each can be moved, styled, deleted and added again; "Edit each part separately" in the listing's settings opens it into them.
- Products is required to publish. The parts share one listing: state in the page address, one products request per page.
- No database change; `product_listing` and the standard pages still work as before. Rules: `ElementRegistry::LISTING`, `ListingElementProps`; storefront `catalog/listing-parts.tsx`, `builder/templates/listing-parts.ts`; editor `listing-parts-edit.ts`, `inspector/listing-forms.tsx`.

## CP2 — Check page and the parts a store page needs (2026-12-25)

- A design lacking two needed parts (a cart without its products and its checkout button) lists both in **Check page**, each with **Add it**. The issue key of an issue about the page as a whole now carries the part it names (`issueSubject` in `page-check-core.ts`); the server's two lines merge the same way.
- The server's "main part missing / hidden" line is dropped from the merged list (`keptServerIssues` in `use-page-check.ts`): the live check works that rule out itself under the same code, so the server's copy only stayed behind after **Add it** / **Show it** until **Check again**. Publishing is still refused by the server as before.
- Found on a real backend, not with the mocked one (which answers the server check with nothing): CP1 walked end to end on the demo store — open the cart into parts, own words, delete and add parts, publish, then a visitor's cart, phone width, the checkout and an empty cart.

## CP1 — The cart page, part by part (2026-12-25)

- A second click on the cart opens it into five parts: products, free delivery progress, coupon box, total, checkout button. Each can be moved, styled, deleted and added again; the total's heading, the buttons' words and the empty cart's words can be changed.
- Products and the checkout button are required to publish and must show to everyone; a design without either gets the standard cart page at run time.
- No database change; `cart_body` and the standard page still work as before. Rules: `ElementRegistry::CART`, `CartElementProps`; storefront `cart/cart-parts.tsx`; editor `cart-parts-edit.ts`, `inspector/cart-forms.tsx`.

## OP1 — The order / thank-you page, part by part (2026-12-25)

- A second click on the order summary opens it into seven parts and a button; each card can be moved, styled, deleted and added again.
- Inside a card every line can be reworded, reordered, removed and put back, with up to 10 own lines of text. `{name}`, `{number}`, `{total}` and `{date}` show the shopper's own order.
- "How to pay" is required to publish; an order that still has to be paid falls back to the standard page if the design has no payment details.
- No database change; `order_summary` and the standard page still work as before. Rules: `ElementRegistry::ORDER`, `OrderElementProps`; storefront `orders/order-parts.tsx`; editor `order-parts-edit.ts`, `inspector/order-forms.tsx`.

## CB4 — Checkout fields edited on the page (2026-12-24)

- Click a field or card of the checkout form on the canvas to open its settings; the form opens into its parts by itself.
- Input field tiles per kind (text, long text, drop-down, label, choices, number, date), added or dragged between the fields of a card.
- Standard fields removed and put back; the ones every order needs are locked.
- Details: [checkout-customization.md](checkout-customization.md).

## CB1–CB3 — The checkout, part by part (2026-12-24)

- A checkout design can hold the checkout's parts as separate elements, set the order, width and words of the standard fields, and add own inputs whose answers are kept on the order. No database change. Details: [checkout-customization.md](checkout-customization.md).

## PB1 — Duplicate page (2026-12-23)

- Start screen rows for the home page, campaign pages and content page designs have a **Duplicate** (copy icon) action for people with `storefront.manage`.
- The dialog suggests `Name (copy)` and `/p/<address>-copy`; the address is checked as for a new campaign page.
- The copy is a new, unpublished campaign page made from the source's current draft; the editor opens on it. The source and its live version do not change.
- A/B tests in the copy start as drafts; custom HTML is left out for people without "Edit custom HTML"; anything a campaign page cannot hold is left out. The success message says how many items were left out.
- API: `POST /api/v1/storefront/builder/documents/{id}/duplicate` (see [technical-solution-design.md](technical-solution-design.md)); new error code `NOT_COPYABLE` with English and Bangla messages.

## PB2 — Bangla first in the side panel (B24e, 2026-12-23)

- While the editor edits Bangla, every element's main text fields edit the Bangla texts; the box under them is "English" (folded) and edits what English readers see.
- Works for every element form at once: the side panel swaps the texts in and out (`inspector/bangla-first.ts`); problems move with their texts.
- New list items typed in Bangla get the same text in English; existing texts are never filled in from the other language.
- Frontend only; no API or data change.

## PB3 — Right-click menu (2026-12-23)

- Right-click an item on the page or a row in Layers: its actions open at the pointer — the mini toolbar's buttons and ⋯ items in one list, Delete last (asks first).
- The menu key or Shift+F10 opens it for the selected item.
- Right-click selects only that item; read only (someone else editing) it only selects.
- The mini toolbar ⋯ menu now renders the same shared item list (`node-menu.tsx`).
- Frontend only; one additive canvas message (`context-menu`).

## PB4 — Keep the newest 50 published versions (2026-12-23)

- Decided with the owner: automatic retention. Each publish keeps the newest 50 published versions of that page (or the theme), every named version and the live one; older ones are removed and audited.
- Version history says so in English and Bangla; the activity log shows the removal.
- No database change; saved copies keep their own limit of 20.

## PB5 — Preferred address (canonical) and nofollow (2026-12-23)

- Page SEO gains *Don't let search engines follow this page's links* and *Preferred address (canonical)* (a full address or a `/` path on the shop), checked in the panel and on the server.
- The server-written head and the storefront's in-app head both use them; with a preferred address the page drops its language alternates.
- No database change; older pages keep their saved shape.

## PB9 — Right-click menu for several selected items (2026-12-23)

- With several items selected, a right-click on one of them (canvas, Layers row, menu key) keeps the selection and lists the group toolbar's actions, Delete all last; items that can't be used say why. No API or database change.

## PB8 — One publish flow for computer and phone (2026-12-23)

- The phone editor and the computer editor publish, publish later and submit for review through one shared hook; the phone gains the computer's messages (unpublished global sections, popup / global texts) and keeps approval status in step when planning a publish. No API or database change.

## PB7 — Duplicate a global section (2026-12-23)

- *Global sections* rows have Duplicate: a new global section for the same place with the current draft, unpublished and used by no page; the editor opens on it. Same endpoint and rules as PB1 / PB6.

## PB6 — Duplicate a popup or bar (2026-12-23)

- *Popups & bars* rows have Duplicate: a new popup with the same content and settings, switched off and unpublished; the editor opens on it. Same endpoint and rules as PB1 (custom HTML needs its permission).

## MF1 — Media library folders (2026-12-23)

- One level of folders in the media library (Media module): create, rename, delete (images are kept), move up to 100 images at a time, upload into the open folder; edited copies keep the folder.
- The builder's picture picker filters by folder and uploads into it.
- Migration: `media_folders` + nullable `media.folder_id` (additive).

Earlier builder phases (B1–B24d) are listed in [STORE_BUILDER_PLAN.md](../ecommerce/STORE_BUILDER_PLAN.md).

## CB5 — A hidden main part stays in sight (2026-12-25)

A store page's main part (checkout form, order summary, a required part) hidden with the eye is still drawn on the canvas, faded and marked "Hidden", together with the section or inner row hiding it (`hiddenMainNodes` in `store-page-core.ts`, passed to `toRenderTree` as `reveal`). Check page offers **Show it** for it (`show` action in `page-check-fix.ts`). Editor only.
