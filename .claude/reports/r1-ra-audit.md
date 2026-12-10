# R1 / RA — back office on phones: audit (code-only, 360/390/414/768 px)

Screens read: dashboard, products list + editor (pictures, variant grid, ST3 stock dialog), media library + picker + editor,
web orders board/detail, POS till (product grid, cart), customers, stock adjustments, online-store admin (theme, banners
form, menus tree), builder phone quick editor (`store-builder/quick-edit/*`), plus shared `components/ui/*`.

## Already fine (no change)
- `components/ui/table.tsx` wraps every `<Table>` in `overflow-x-auto`; raw `<table>`s in features are wrapped or tiny.
- `components/ui/dialog.tsx` already has `max-w-[calc(100%-2rem)]` on phones (consumers only widen at `sm:`).
- `components/ui/input.tsx` / `textarea.tsx` are `text-base md:text-sm` (no iOS focus zoom).
- `PageHeader`, product/order/customer filter rows: `flex-wrap`; fixed select widths are <= 16rem (fit 328 px).
- Pictures: thumbnails are fixed boxes with `object-cover` (product editor `size-24`, order lines `size-10`,
  quick editor `size-12`/`size-16`, option photos) or square boxes with `object-contain` (media grids) — nothing squashed.
- Media library grid 2 cols at 360 px; picker 3 cols in the dialog (~93 px tiles); image editor stacks below `md`.
- Product editor, banner form, theme page, menus tree, adjustments, order detail: grids are `sm:`/`md:` prefixed (stack).
- Builder canvas is an iframe, so back-office CSS never reaches the store preview.

## Problems found
| # | file:line | problem | fix |
|---|---|---|---|
| 1 | components/ui/dialog.tsx:63 | No max height / scroll: ~115 of 162 dialogs (no own `max-h`) grow taller than a phone screen; the centred box then cuts off its top and its Save buttons, with no way to scroll. | Default `max-h-[calc(100dvh-2rem)] overflow-y-auto` (consumers' own `max-h-*`/`overflow-hidden` still win via `cn`). |
| 2 | store-builder/publishing/review-dialogs.tsx:339, versions-panel.tsx:513 | Full-screen dialogs (`h-[100dvh]`) would be capped by #1. | Add `max-h-none`. |
| 3 | components/ui/tabs.tsx:25 | `TabsList` is `inline-flex w-fit`, nowrap triggers: status tab lists (reviews, questions, form submissions, landed cost, system errors, web returns, receipts, bills...) push the page sideways at 360 px; ~25 lists have no scroll wrapper. | Default variant: `max-w-full overflow-x-auto overflow-y-hidden`; `justify-center` -> `justify-center-safe` (first tab never clipped); `Tabs` root `max-w-full` so it also holds inside flex-wrap rows. Line variant untouched (its underline sits outside the box). |
| 4 | components/ui/command.tsx:76 | `CommandInput` is `text-sm` (14 px): iOS zooms the page on focus (POS customer picker, product/customer searches, pickers). | `text-base md:text-sm`, same as `Input`. |
| 5 | features/storefront/festivals/festival-dialog.tsx:72 | Native `<select>` `text-sm` -> iOS focus zoom. | `text-base md:text-sm`. |

## Left as is (noted)
- Sheets: consumer `w-*` loses to the sheet's own `data-[side=right]:w-3/4` (higher specificity), so every side sheet,
  incl. the builder site-styles drawer (`w-[26rem]`), is 75 % of a phone's width — fits; not changed.
- POS till product tiles `aspect-[4/3] object-cover` crop square product photos a little; same on computers, not broken.
- Store-builder desktop editor panels (`w-72`/`w-80`/`w-96`, raw `text-xs` inputs): computer-only editor; phones use the quick editor.
- No global "16 px on phones" CSS rule: the only small native fields outside the desktop builder are #4/#5.
