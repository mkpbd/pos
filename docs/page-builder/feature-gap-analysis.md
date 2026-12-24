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
| G7 | **Quick editor repeats the desktop publish orchestration.** | Noted as follow-up in STORE_BUILDER_PLAN §B24d. | P2 (debt) | **Done** (PB8: `publishing/use-publish-flow.ts`). |
| G8 | Popups and global sections cannot be duplicated from their lists. | Only templates and (now) pages have duplicate. | P2 | **Done** (popups in PB6, global sections in PB7). |

Not gaps (intentional):

- **File-upload form field** — left out on purpose (anonymous uploads to the store's storage are a security and storage risk).
- **Real-time co-editing** — the lock + presence + comments model is deliberate; it avoids merge conflicts on structured JSON.
- **Meta keywords** — ignored by search engines.
- **Arbitrary page scripts** — refused by design; custom HTML is sanitized and permission-gated.

## Round 2 — found in a real browser (2026-12-23)

The brief's "potential additions" all exist already: layers tree (`layers-panel.tsx`), global design system (theme + global sections), reusable components (My sections, global sections), copy / paste between pages (`clipboard.ts`, `copy-to-pages.tsx`), autosave, version history (`publishing/`), keyboard shortcuts (`shortcut-sheet.tsx`), responsive controls (per-device styles, order, visibility), component search (Add panel search, Ctrl+K), beginner / advanced modes (Easy mode). No duplicates were added.

| # | Finding | Evidence | Priority | Decision |
|---|---|---|---|---|
| G9 | Right-click menus stuck at 128 px, shortcuts cut off | screenshot; `DropdownMenuContent` takes the 0 px anchor's width | P1 | **Done** (105a2498) |
| G10 | After Duplicate the toolbar covers the originals | screenshot | P1 | **Done** (302da956); follow-up for a column with the same box as its item (uncommitted) |
| G11 | With the first item of the page selected there is no room above, so the toolbar goes below and covers the next item (the text under the top heading) | screenshot `a04` | P2 | **Done** (R1; R5 for any item): beside the item's words in its top row; the canvas reports each item's ink |
| G12 | Visual bugs pass every jsdom test: G9–G11 were only seen on screenshots | found by screenshots, not tests | P2 | **Done** (R2): `run-pos/scenarios/builder-smoke.mjs` checks toolbar overlap and menu clipping in Chromium; it fails on the old G9–G11 code |
| G13 | The toolbar of a new Image (empty, or a tall picture) covers the heading or button right above it: no room below, and no words to sit beside | screenshots `fail-image-from-media-library`, `r3-image-set` (R3 run) | P2 | **Done** (R6): over the Image's own top-right corner when no words are there; the smoke scenario checks both the empty and the picked Image |

## Round 3 — found in a real browser (2026-12-23)

Walk: devices (tablet, mobile), keyboard delete + undo, a long heading, copy / paste style, hide an item, save conflict (409), invalid save (422), offline, undo after a template insert, version history, Bangla, dark, a 1280×720 window. Mocked backend, Chromium.

| # | Finding | Evidence | Priority | Decision |
|---|---|---|---|---|
| G14 | An item at the canvas's top edge (the first item, or any item scrolled to the top) whose words fill its top row: no room above, no room beside its words, so the toolbar goes below and covers the next item. Seen with a 3-line heading on desktop, and the normal heading on tablet and mobile (narrower frame, so the words reach the right edge) | screenshots `r3a-long-heading`, `r3a-toolbar-mobile`; layout check "heading toolbar covers e_story" on tablet, mobile, long heading | P2 | **Done** (R7): over the item's own top-right corner, not the next item, when nothing else fits; the smoke scenario checks tablet, mobile and a long heading |
| G15 | The browser mock has no version-history routes, so the history panel opens empty and restore / compare are never exercised in a browser | `backend.unmocked` lists the versions route; screenshot `r3a-version-history` | P3 | **Done** (R8): the mock answers the version routes; the smoke scenario saves a copy, compares and restores |

| G16 | A toast from the last action ("“Smoke copy” is saved…") sits over the compare screen's top-right buttons ("Restore “Before” to the draft", the change count) until it fades | screenshot `smoke-08-compare` (R8 run) | P3 | Noted; no change proposed (it fades after a few seconds, and Escape or its close button dismisses it) |

Checked and working (no change): Delete / Backspace opens "Delete this <type>?" with the right type for heading, text and button, and Ctrl+Z brings the item back; hide from Layers (struck through, gone from the canvas); 409 opens "This page changed in another tab" with *Load their version* / *Keep mine*; 422 shows "Can't save — 1 problem", which opens the problem; offline shows "Offline — will retry", then saves; undo after a template insert; every button has a name; Bangla: all editor text is Bangla (English left is page content and the effect sample "Abcd"); dark mode; 1280×720 has no horizontal scroll.

Not a finding: the first walk saw "Delete this heading?" with text selected. A clean re-run gives the right title for each type; the first walk had left the heading selected after its mobile step failed. Also noted, no change proposed: at 1280×720 with both side panels open the desktop canvas drops to 44 %; both panels already collapse.

## Round 4 — found in a real browser (2026-12-23)

Walk: keyboard-only editing (arrows, Enter to edit, Tab order, focus mode, Layers shortcuts), editing text on the page with the format bar, inner row, Style tab on mobile, Easy mode, the zoom label, the checks panel, Bangla toolbar labels, a 40-section page, an item scrolled to the top edge. Mocked backend, Chromium.

| # | Finding | Evidence | Priority | Decision |
|---|---|---|---|---|
| G17 | Editing text on the page: Esc throws the typing away, but the shortcut sheet (`?`) lists Esc as "Finish editing" ("এডিট শেষ করুন"). Tab, Enter in a one-line field, or a click outside keep it. Only the field's screen-reader label says "Escape cancels" | probe: type, Esc → draft unchanged; type, Tab or click away → saved | P2 | **Done** (R9): Esc keeps the typing and finishes, as Tab does; Ctrl+Z takes it back. The sheet, the field label and the Bangla manual say so |
| G18 | While a text is edited on the page, its format bar (bold, italic, link, lists) sits right above it and covers the item above (the heading over the text) | screenshot `r4e-dblclick` | P3 | **Done** (R10): the bar tries above-left, above-right, below-left, below-right and takes the one that hides least of the other items' ink; the smoke scenario checks it |
| G19 | With no page address, the disabled Preview and phone-preview buttons sit in `<span tabindex="0">` wrappers (so their tooltip still shows). The phone-preview one is a tab stop with no name; screen readers say nothing there | Tab walk: `… Preview > SPAN > Publish` | P3 | **Done** (R11): Preview, phone preview and Publish stay focusable buttons with their names, `aria-disabled` and the reason as their description; pressing one shows the reason |

Checked and working (no change):
- ↑ / ↓ move the selection (heading → text → button → text).
- Enter starts editing the selected text on the page. So do a double-click and a click away; Tab saves.
- Ctrl+F and Alt+↑ / ↓ work in the Layers panel, where the sheet lists them ("In the Layers panel").
- Ctrl+\ hides both panels (canvas 915 → 1366 px) and brings them back.
- Tab reaches the canvas.
- Inner row is added after the selection, with its toolbar clear.
- The Style tab on mobile says "Styling for Mobile".
- Easy mode shows fewer controls and a "More options" link; its switch is labelled.
- The zoom percentage is a label ("scaled to fit the space between the panels"), not a control.
- The checks panel lists the warning, the tip and the speed score. The rail button reads "Check page 1 warning".
- Bangla toolbar labels and placement are fine.
- A 40-section page (161 layers, 38 KB draft): load 1.2 s, select 161 ms, edit to canvas 69 ms, Ctrl+D 78 ms, Layers 259 ms. No console errors.
- An item scrolled to the top edge has its toolbar clear (R7).
- Local `pos` live pages: `storefront:builder-check-live` 17 / 17 pass.

## Round 5 — found in a real browser (2026-12-23)

Walk: the Add panel (search, add by click), the command box, several undos and redos, links (custom link on a button, a link on selected words, unsafe addresses), an image from the media library, drag to reorder, hiding an item on one device, section column layouts, tablet-sized windows, leaving with unsaved changes. Mocked backend, Chromium.

| # | Finding | Evidence | Priority | Decision |
|---|---|---|---|---|
| G20 | A thin item (a new Divider) under a heading: the toolbar sits above it on the left, over the heading's words, although the heading's words end well before the right edge and the spot above on the right hides nothing | screenshot `r5-add-click`; `toolbarPosition` has no words to sit beside and no height to sit over, so it falls back to above-left | P2 | **Done** (R12): when above on the left hides part of another item, the toolbar tries above on the item's right edge and takes it when that hides less than half as much; the smoke scenario checks it |
| G21 | A tablet-sized window (768–1279 px) opens the full editor with the Add panel and the inspector open. At 820 × 1180 (an iPad upright) the canvas is 135 px wide at 10 % and the heading's toolbar is wider than the canvas; 1024 × 768 gives 25 %, 1280 × 800 gives 44 % | screenshots `r5e-820`, `r5e-1024`; the quick editor starts only below 768 px | P2 | **Done** (R13): a window under 1280 px opens with the left panel closed (Easy mode too); at 820 px the canvas is 423 px at 31 %, at 1024 px 627 px at 46 %; the smoke scenario checks it |
| G22 | The command box loads the first time it opens. Keys typed straight after the first Ctrl+K reach the page; the "c" in "spacer" is the add-comment key, so the comment box opens and takes the rest of the typing | first open 365 ms on the local dev server; with the box's code 600 ms slow and typing at 60 ms a key: empty search, comment box open (screenshot `r5d-fast-typing`) | P3 | **Done** (R14): the editor fetches the command box's code while it is idle after opening; typing straight after the first Ctrl+K lands in the box; the smoke scenario checks it |
| G23 | An item set not to show on phones (Advanced → Show on) disappears from the canvas in the Mobile view, as it does for shoppers. Nothing marks it there or in Layers; selecting it in Layers shows no outline and no toolbar. "Hide from visitors" instead keeps the item on the canvas, faded | screenshot `r5c-mobile-hidden`; `compileVisibility` writes `display:none` for the canvas too | P3 | **Done** (R15): in the editor only, the item stays on the canvas in that device's view, faded with a dashed outline and a "Not on phones" (tablets / computers) tag; its Layers row has the matching mark; it can be selected there. Shoppers' pages still leave it out; the smoke scenario checks it |
| G24 | While text is edited on the page, Ctrl+K does nothing: no link box and no command box. The shortcut sheet lists Ctrl+K under "Anywhere", and the format bar's Link button has no key | probe: words selected, Ctrl+K → no dialog | P3 | **Done** (R16): in a text with formatting, Ctrl+K (⌘K) opens the same link box as the format bar's Link button; the sheet's text group and the button's tooltip show the key. A plain text (a heading) keeps Ctrl+K to itself, as before; the smoke scenario checks it |
| G25 | The Add panel's search finds only the shown name and hint. The command box also knows Bangla and other words for each element, so "ছবি" or "photo" finds Image in Ctrl+K but nothing in the Add panel (English admin) | probe: Add panel "ছবি" → nothing; `add-panel.tsx` does not use `ELEMENT_WORDS` | P3 | **Done** (R17): the Add panel searches the same words as the command box (`elementWords` in `command-words.ts`) with its matcher; "ছবি", "photo" or "separator" now find their element; the smoke scenario checks it |

Checked and working (no change):
- Add panel: "spac" finds Spacer; "zzz" says "No element matches “zzz”."; a click adds the element after the selection and selects it.
- Undo and redo over several steps (Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y) go back and forward correctly.
- A custom button link `javascript:alert(1)` or `shop` is marked invalid on the field ("Use a site path such as /sale or an http(s) URL."). The server refuses it on save (`LinkTarget::isSafeElementLink`), and the storefront draws only safe addresses (`safeUrl`).
- The link box for selected words refuses `javascript:` and saves `/shop` as a link.
- The image picker lists the media with folders; "Use image" sets the picture and the inspector offers Change / Remove and alt text.
- Dragging an item to the top edge of the canvas shows a full-width line and drops it into a new section above.
- Show on: Mobile off strikes the Mobile button and says "Only on desktop and tablet."
- Section → Content lists the column layouts (one, two equal, narrow and wide, …).
- Leaving with unsaved changes (saving fails) asks "Leave without saving?" with Cancel / Leave anyway.
- Local `pos` live pages: `storefront:builder-check-live` 17 / 17 pass.

## Round 6 — found in a real browser (2026-12-24)

Walk: copy and paste (Ctrl+C / Ctrl+V), Ctrl+D, Delete with its confirmation, undo / redo, Esc to the item that holds the selection, Arrow keys between items, an inner row (add, put an element into an empty column, resize the columns by keyboard and by drag, padding handles), the View menu and the zoom readout, the toolbar of each item at window widths 1280 / 1366 / 1440 / 1536 / 1600 and in the Tablet and Mobile views, the editor in Bangla at 1366 and 1600, the dark admin theme with the command box, and the Tab order from the top bar.

| # | Finding | Evidence | Priority | Decision |
|---|---|---|---|---|
| G26 | On a laptop-sized window (1280–1440 px wide), selecting the page's first heading puts its toolbar over the text under it (and over the button at 1280). There is no room above it (the canvas's top edge), the heading's words fill too much of its row for the spot beside them, and the heading is too thin for its own corner, so the toolbar goes below. A click on that text then hits a toolbar button instead: the colour picker at 1440, Delete (it asks first) at 1366. At 1536 px and up the toolbar sits beside the words. The same happens in the Tablet view at 1366. The text's words take only the left part of its row, so the spot below on the right would cover nothing | screenshots `r6e-1440-text`, `r6e-1366-button`; toolbar 412,85 over the text at 412,91 (1440), 406,82 over 406,88 (1366); measured with each item's words: "1280 Desktop heading: covers text+button", "1366 / 1440 Desktop heading: covers text", "1366 Tablet heading: covers text" | P2 | **Done** (R18): the toolbar slides to the heading's right edge below it, clear of the text's and the button's words, at 1280, 1366 and 1440 and in the Tablet view; the smoke scenario checks a 1366 × 768 window |

Checked and working (no change):
- Ctrl+C on an item says "Text copied. Paste it on any page with Ctrl+V."; Ctrl+V pastes the copy after the selection and selects it. Ctrl+D duplicates; Ctrl+Z and Ctrl+Shift+Z go back and forward.
- Delete asks "Delete this text? … You can undo this." with Cancel focused, so Enter keeps the item.
- Esc goes from an item to its column, then to the section; ↓ / ↑ move the selection to the next / previous item.
- A new inner row has two empty columns; clicking one and then Add Heading puts the heading in that column. The column divider is a slider ("Width of columns 1 and 2", "50 % and 50 %"): → moves it 5 % (60 / 40), a drag of 80 px moves it to 70 / 30. Padding handles are sliders too (↑ more, ↓ less, not below 0).
- View menu: Preview as, Preview motion, Motion themes, Play page, Preview dark. The zoom readout explains itself ("The canvas is scaled to fit the space between the panels").
- In Bangla (1366 and 1600) nothing in the top bar, the panel rail, the Add panel or the inspector is cut off; the only clipped texts found are the screen-reader-only names.
- The dark admin theme: the editor, the inspector and the command box are readable; the canvas keeps the store's own colours.
- Tab order: back, page title, the three devices, View, Find, Preview, phone preview, Publish, More, then the open panel (Layers: search, each row's drag / hide / more buttons, one row in the tab order at a time). Every stop shows a focus ring.
- In the Mobile view the text's toolbar covers the heading's last line: above hides the heading, below hides the whole button, and the phone-wide text is narrower than the toolbar, so there is no free spot; left as it is.

## Round 7 — found in a real browser (2026-12-24)

Walk: typing in the inspector and undoing it, Ctrl+Z inside a field, Alt+↑ / Alt+↓ with an item selected on the page, a text size set for Mobile only, every panel of the left rail (Add, Layers, Templates, Global, Colours & fonts, Check page, Comments, Insights, A/B tests), a ready-made colour palette and the canvas, the Easy mode switch, and each rail button's accessible name.

| # | Finding | Evidence | Priority | Decision |
|---|---|---|---|---|
| G27 | Alt+↑ / Alt+↓ with an item selected on the page only moves the selection to the previous / next item; the item stays where it is. In the Layers panel the same keys move the item one place, and the shortcut sheet lists them only under Layers. Someone who learnt them there, or expects them from other editors, presses them on the page and sees the selection jump instead, with nothing saying why. The editor's key handler gets no Alt flag (`handleKey` in `editor.tsx` treats Alt+↓ as ↓), and the canvas does not pass Alt with arrows on (`isEditorShortcut` in `protocol.ts`) | probe `r7a`: heading selected, Alt+↓ → the text is selected, the order on the page is unchanged (heading, text, button) | P3 | **Done** (R19): Alt+↑ / Alt+↓ move the selected item (or the selected items) one place from the page too, in the current device's order; plain ↑ / ↓ still select, and the shortcut sheet lists the keys under "Changing the selection" as well; the smoke scenario checks it |

Checked and working (no change):
- Typing " today" into the inspector's text field is one undo step: Ctrl+Z on the page takes the whole word away, and Ctrl+Z inside the field undoes the field's own typing.
- A text size set in the Mobile view (20 px) applies only there; Desktop keeps 48 px, and the field shows the per-device dot and a reset button.
- Each rail panel opens with its own content or a proper empty state (Global, Comments, Insights, A/B tests). Check page lists a warning (no search description), a tip and a speed score of 100; its rail button is named "Check page 1 warning" for screen readers.
- Colours & fonts opens the Site styles drawer beside the page; a ready-made palette (Ocean Blue) recolours the canvas at once (the button turns blue within 150 ms) and stays after the autosave. A first probe showed no change because the mocked backend answered every save with the old colours.
- In the Mobile view the heading's toolbar covers the text under it: the toolbar is wider than the phone-wide heading (the known R7 limit, a toolbar with icons only was not done).

## Round 8 — found in a real browser (2026-12-24)

Walk: a button's Link field with a short and a long list of pages, categories, brands and posts; the Style tab's Spacing and Border fields with the keyboard; Copy style / Paste style; the ⋯ menus of the toolbar, the group toolbar and the Layers rows next to the right-click menu; the Page panel's search and sharing fields; the Easy mode switch.

| # | Finding | Evidence | Priority | Decision |
|---|---|---|---|---|
| G28 | The ⋯ menus of the item toolbar, the group toolbar ("2 selected") and the Layers rows (items and sections) are 128 px wide, so most of their items wrap onto two or three lines beside their shortcuts: "Paste / after / this  Ctrl+V", "Computers and tablets / only", "Duplicate 2 / items", "Test a different version" with its hint. The right-click menu with the same items is 229 px wide and reads on one line each. Same cause as G9: the shared dropdown takes its trigger's width (a 30 px icon button, so its 128 px minimum); the right-click menu got `w-max` in 105a2498, these four menus did not (`mini-toolbar.tsx` twice, `layers-panel.tsx` twice) | screenshots `r8f-paste` (toolbar ⋯ on the heading), `r8g-layers-menu` (Layers row ⋯, 2 selected); measured widths: toolbar ⋯ 128, group ⋯ 128, Layers item ⋯ 128, Layers section ⋯ 128, right-click 229 | P2 | **Done** (R20): those menus, and the Comments, Templates and top bar ⋯ menus opened from small icon buttons too, take the right-click menu's `w-max max-w-72`; every item reads on one line (English and Bangla); the smoke scenario checks it |
| G29 | The Link field (buttons, images, menus, every `LinkField`, 32 places) is a plain dropdown of every page, category, brand, blog category and post (the link-targets API returns them all). With 3 pages, 40 categories, 20 brands and 60 posts it holds 134 options; the pages start below the bottom of the list, and the only way to find one is to scroll or type its first letters: typing "Eid" cannot find the post "Best Eid offers this year". The command box and the Add panel already search by any word | probe `r8e`: 134 options, list 523 px tall with a scroll arrow, typing "Best" reaches the post, a word from its middle does not; screenshot `r8e-long` | P3 | **Done** (R21): the Link field opens a list with a search box; any word of the search, in any order, is looked for in an option's name and its group; the groups, options, saved values and set-up hints are unchanged; the smoke scenario checks it |
| G30 | Paste style is greyed out with no reason when the copied style does not fit (a button's style on a heading), when nothing has been copied yet, or on a global block. The other unavailable items of the same menu say why on a second line ("Make global… Select just one section to make it global."); the toast after Copy style only says "Select another one" | screenshot `r8f-paste`: heading's ⋯ menu after copying the button's style, Paste style `aria-disabled` with no description; `canPasteStyle` in `commands.ts` has the three reasons | P3 | **Done** (R22): a greyed-out Paste style says why on a second line (nothing copied yet; the copied style is from a button, so it can’t go on a heading), and Paste style to all says when the style fits none of the selected items; the smoke scenario checks it |

Checked and working (no change):
- Spacing fields (margin, padding) take the keyboard: ↑ adds 1, Shift+↑ adds 10, ↓ takes 1 away, and the canvas follows at once. Border rounding applies at once too.
- The Link field is labelled ("Opens"); typing the first letters of an option jumps to it ("Car" → Cart); options that need set-up first (WhatsApp, Messenger, Call us, Order form) are greyed out and say where to set them up.
- Copy style says "Style of the button copied. Select another one and choose Paste style."
- The Page panel shows the title, the address with Change address…, the last published version, and the search and sharing fields with their counters ("0 of 70 characters").
- The Easy mode switch turns it on and the rail drops A/B tests.

## Round 9 — found in a real browser (2026-12-24)

Walk: Delete with its confirmation and Ctrl+Z (where the selection goes), a column emptied of every item, an Image, a Spacer and an Inner row added from the Add panel, a section's Content and Style tabs (background colour), a second section made by Add with the section selected and by a drop under the last section, moving a Layers row by its grip and by its name, moving the heading on the page by its toolbar grip.

| # | Finding | Evidence | Priority | Decision |
|---|---|---|---|---|
| G31 | A newly added item opens on the inspector tab used last. After styling anything (Style tab), a new Image opens on Style: size and border fields, while Choose image, the one thing a new Image needs, is on the Content tab out of sight, and the picture on the page is an empty box (G32). Keeping the tab while moving between items that are already there is useful (style several in a row); for a just-added item it hides its first field. The R3 smoke step tripped on this and was changed to open the Content tab itself (testing report, R3) | probe `r9c`: section Style tab, then Add → Image: inspector "Image · Content · **Style** · Advanced … SIZE Width…"; screenshot `r9c-3-image`; `SingleInspector` keeps one `tab` state for every node (`inspector.tsx`) | P2 | **Done** (R23): an element just added from the Add panel (click or drag), the command box or the page check opens on its Content tab, once; picking an item already on the page keeps the tab; the smoke scenario checks it |
| G32 | An Image with no picture yet is an empty box on the page in the store's surface colour (white on a white or default section), with no icon and no words; the only hint is the selection outline. The storefront itself leaves it out, so only the editor and the draft preview draw it | screenshot `r9c-3-image` (a white box under the button); `Image` in `page-renderer.tsx`: `draft ? <div className="b-image grid min-h-24 place-items-center bg-sf-surface" aria-hidden />` | P3 | **Done** (R24): on the editor canvas an Image with no picture shows a picture icon and "Choose a picture"; a click on it opens the picker (titled "Choose a picture", not "Replace picture"); the draft preview and the storefront are unchanged |
| G33 | A column with nothing in it is a striped strip on the page with no words (`.b-col:empty` in the canvas CSS). The inspector says "Empty: drag elements here.", but not that clicking an element in Add also fills the selected column (it does), and the only + near it, on the column's toolbar, adds another column | probe `r9b`: empty column's text "", no `::before`; Add → Heading with the column selected puts the heading in it; screenshot `r9a-2-empty` | P3 | **Done** (R24): an empty column on the editor canvas says "Drag an element here, or click one in Add" in its striped area (English and Bangla) |
| G34 | Pressing on a Layers row's name and dragging selects the words of the rows it passes over (blue text highlight across Heading / Text); the row does not move. Rows move only by their grip, which is by design (the grip is its own named button for Alt+↑ / ↓ too), but the stray text selection looks broken | first `r9c` run: drag from the Button row's name to the Heading row, order unchanged, labels highlighted; the same drag from the grip moves the Button first | P3 | **Done** (R25): the Layers tree is `select-none`, so a press and drag off a row's grip selects no words; rows still move by their grip and Alt+↑ / ↓; the Layers search box keeps its text selectable. (The browser starts the selection only outside the row's buttons, e.g. in a row's left edge or indent, not on the name itself) |

Checked and working (no change):
- Delete asks first ("Delete this text? It is removed from the page. You can undo this."), as round 6 found; after it the next item is selected, and Ctrl+Z brings the text back selected.
- A section's Style tab: Background → Colour shows the colour field (theme card background by default) and the canvas follows.
- Add with a whole section selected puts the new element in a new section after it; dragging an element under the last section starts a new section, and the drop line then spans the whole canvas (a line inside a column is as wide as the column).
- Dragging the heading by its toolbar grip under the button moves it there (a new section, as the full-width line showed) and keeps it selected.
- A new Spacer (Height: Standard, 24 px) and Inner row (2 columns, Add column) open with their own fields.
- `php artisan storefront:builder-check-live` on local `pos` (read-only): 17 / 17 live documents pass.
