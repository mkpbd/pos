# Step U3: editor items

Date: 2026-12-25. Status: built, tested and accepted. Based on the [technical design](03-technical-design.md), sections 9 and 13.

Everything here works for **every design**: store pages, headers, footers, pop-ups, and the pages of the admin.

## 1. What is new

| Item | How to use it |
|---|---|
| **Rename** | *Rename* in the menu of an item, `F2`, or a double-click on its name in Layers. The name (up to 60 characters) shows in Layers, in the side panel, on the item's toolbar and in the list of changes. Visitors never see it |
| **Lock** | *Lock* in the menu, also for several items at once. A locked item can be selected and copied. It cannot be changed, moved, hidden or deleted, and neither can anything inside it. The message says what is locked and has an *Unlock* button |
| **Ungroup** | *Ungroup* in the menu of an inner row puts its elements back where the row was. For a section it is *Join with the section above*. When it cannot be done, the menu says why |
| **Find a setting** | The magnifier at the top of the side panel. Type "margin", "colour" or "link": all three tabs are searched, also by other common words. Choosing a result opens its tab and group |
| **Reset style** | The arrow beside a style group clears that group. *Reset all style* at the end of the Style tab clears the element. *Reset style* in the menu does the same without opening the panel, also for several items. Each is one undo step |
| **Laptop** | A fourth button beside desktop, tablet and phone. The page is drawn 1152 px wide; 1024, 1180 and 1279 px can be chosen. Style and column widths set there apply to screens narrower than 1280 px |
| **While pressed** | Style group for buttons and for elements with buttons inside: move down or get smaller, background, text colour |
| **Can't be used** | Style group for elements with buttons and fields inside: background, text colour, opacity. For example a *Place order* button while the order is being sent |

## 2. How the laptop width works

| Screen | Uses |
|---|---|
| 1280 px and wider | Desktop values |
| 1024 to 1279 px | Laptop values, otherwise desktop |
| 640 to 1023 px | Tablet values, otherwise laptop, otherwise desktop |
| Up to 639 px | Phone values, otherwise tablet, laptop, desktop |

- **A laptop value also reaches tablets and phones** that have no value of their own. This is how tablet values already reached phones.
- **A design without laptop values looks exactly as before.** Its styles contain no laptop rule; a test checks this.
- A laptop is a kind of computer: "Show on desktop", the order of items, visitor rules and the statistics treat it as desktop.

## 3. How it was checked

| Suite | Result |
|---|---|
| Backend, all Storefront tests, on PostgreSQL | 917 passed |
| Frontend, all | 4,969 passed, 4 skipped (as before) |
| Type check, code style, build | No errors |
| Browser walk `builder-u3` (new) | 9 steps, all pass |
| Browser walks from before | `builder-smoke` 36 steps, `app-design-customers` 24, `app-design-pages` 12 (one new: a laptop width on a real admin page, in the editor and live), all pass |

**Two mistakes were found in the real browser and corrected:**

1. *Fast typing into a locked text stayed visible on the canvas.* It was never saved, but the page looked changed. The words now go back. The same mistake existed before U3 when someone else was editing the page.
2. *The fourth device button cut off the Bangla line* "Styling for desktop" in the side panel. The line is shorter now.

A test publishes a page with names and locks on a section, a column, an inner row and a button, and checks that none of them reaches the visitor. It fails when one is let through.

## 4. How it is put together

| Piece | Where |
|---|---|
| Name and lock: rules | `backend/…/Storefront/Domain/Builder/BuilderDocumentSchema.php` (`marks`), `frontend/src/features/store-builder/item-marks.ts` |
| Every edit is checked against locks in one place | `store.ts`, `apply` |
| Names and locks are taken out before a page is sent | `BuilderPageRenderer.php` |
| Laptop, pressed and disabled values: what is allowed | `StyleSchema.php`, and its copy for the browser `storefront/builder/validate.ts` |
| Styles written for the page | `storefront/builder/compile-styles.ts`, `control-states.ts` |
| Reset | `inspector/style-reset.ts` |
| Find a setting | `inspector/setting-search.ts`, `setting-search-box.tsx` |

**Size** (gzip): the page builder grew from 441.8 to 449.4 KB, a store page from 491.2 to 491.8 KB, any admin page from 584.4 to 585.5 KB.

New values are optional and saved only when set. No table, column, index, permission or setting was added.

**Rolling back:** an earlier release ignores the new values and drops them from a draft the next time that draft is saved. Published versions keep them; the names would then be in the data sent with a page, though nowhere on it.

## 5. Good to know, and limits

- **A lock is an aid, not a permission.** Everyone who may edit the page may unlock.
- A global section has no name or lock on the page that uses it. It has its own title and is edited on its own.
- Ungrouping removes the design of the row or section itself, such as its background. Undo brings it back.
- *Reset* of a background keeps a background video; that is content, not style.
- The *Button* element is a link and is never switched off, so it has *While pressed* but not *Can't be used*.
- In Easy mode the search finds only the settings that Easy mode shows, and says so.
- Choosing Laptop, Tablet or Phone shows the size menu beside the device buttons, and the buttons move a little to the left. It was like this before for Tablet and Phone.

## 6. Not part of this step

Also described in section 9 of the design: the page picker inside the builder came with [U4](07-u4-list-pages.md), the headings for the 11 property groups and the read-only view of what a part is bound to and which rules apply with [U5](08-u5-record-pages.md).

## 7. Next

U4, the list pages: columns, filters and buttons of the lists, in groups by module.
