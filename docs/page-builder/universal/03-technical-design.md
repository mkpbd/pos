# Universal page builder: technical design (phase 3)

Date: 2026-12-25. Status: **approved on 2026-12-25. Steps U1 (Customers, see [U1 pilot](04-u1-customers-pilot.md)), U2 (every page as a whole, see [U2](05-u2-all-pages.md)), U3 (editor items, see [U3](06-u3-editor-items.md)), U4 (list pages part by part, see [U4](07-u4-list-pages.md)) and U5 (create, edit and detail pages and dashboards, see [U5](08-u5-record-pages.md)) are built, and the pilot of U5b (windows opened from a page, see [U5b](09-u5b-windows.md)). U6 (settings and reports) and [U7](21-u7-admin-styles.md) (admin styles) are built too. Of U8 (protected pages) [accounting](22-u8-accounting.md) is built; the rest of U8, and U9, are not.** Based on the [system audit](01-system-audit.md) and the [page inventory](02-page-inventory.md).

## 1. Decision in short

Keep the one existing builder and teach it a new kind of document: the design of an application page.

- The page keeps running its own code: requests, permissions, calculations and saving.
- The page tells the builder which blocks and items it has, by name.
- A published design says where the blocks go, how they look and what the items are called.
- With no published design, the page is drawn exactly as today.

Pages join at one of three levels, so all pages get something early and the detailed work follows page by page.

| Level | What the page must do | What becomes editable |
|---|---|---|
| 1. Frame | Nothing. The wrapper sits in the route map | Title, description, width, spacing, background, extra content above and below |
| 2. Items | Give ids to columns, fields, cards and tabs | Names, help text, order, width, visibility |
| 3. Parts | Hand over its blocks separately | Free placement of blocks in sections and columns, with a style for each block |

### Why not the other ways

| Option | Why not |
|---|---|
| An element type for each block, as in checkout | About 80 files for each page. Not possible for 172 pages |
| Rebuild pages from generic, data-bound elements | Moves business rules into saved designs. Breaks permissions, validation and tests |
| Style pages from outside with CSS only | Class names are not stable, and reordering with CSS breaks keyboard and screen reader order |
| A second builder for the admin | Not allowed by the brief, and would double every later change |

## 2. Current architecture

    Editor (admin) --draft JSON--> API --> builder_documents (draft)
        |                                        | publish
        | messages                               v
    Canvas iframe (PageRenderer)          builder_versions (snapshots)
                                                 |
                                          Store page (PageRenderer)

The admin pages are outside this picture today.

## 3. Target architecture

    Route map --> AppPage wrapper --(no design)--> page as today
                      |
                      +--(published design)--> PageRenderer (loaded only now)
                                                  |-- free elements: heading, text, image ...
                                                  +-- app_part --> block handed over by the page

| New piece | Purpose |
|---|---|
| Page registry | One short definition file beside each page |
| `AppPage` wrapper | Finds the published design and draws the page with it |
| Element type `app_part` | One type for all application blocks. It stores the part id and the item changes |
| Admin canvas | The real admin page inside the existing editor |
| Document kind `app` | Key `app:<page id>`, for example `app:customers.list` |

Reused without change: the editor, Layers, undo, autosave, locks, versions, compare, review, schedule, comments, export and import, page check.

## 4. Page registry

One file beside each page. Example (shape only):

```ts
export default definePage({
  id: 'customers.list',
  route: '/customers',
  permission: 'customers.view',
  type: 'list',
  parts: {
    header:  { class: 'functional', required: true },
    filters: { class: 'functional' },
    table:   { class: 'functional', required: true, items: {
      name:    { required: true },
      phone:   {},
      balance: { permission: 'sales.view' },
    } },
  },
})
```

- A page without a file still has level 1: one required part called `page`.
- A build script writes all definitions to one JSON file that the backend reads, so the server checks drafts against the same list. A test on each side fails when the file is out of date.
- When a part is renamed in code, the definition keeps the old id in `was`, so saved designs keep working.

## 5. Component registry and the three classes

The existing element registry stays. Each entry already says where it may be used; a new place, `app`, is added.

| Class | Examples | May change | May not change |
|---|---|---|---|
| Visual | Heading, text, image, divider, tabs, accordion, link button | Everything | - |
| Functional | Table, filter bar, form section, summary cards | Place, style, names, help text, order, width, visibility of optional items | Data source, actions, validation |
| Protected | Payment box, POS cart, ledger lines, stock lines, approval buttons, permission grid | Place inside approved areas, names, help text, approved styles | Hide, delete, duplicate, conditions |

Rules for all application parts:

- A part is on the page at most once. Copying a part offers a move instead.
- Deleting an optional part puts it in the Add panel, under *Parts of this page*. Nothing is lost.
- Store elements such as product lists, newsletter and order forms are not offered on admin pages. Custom HTML is not offered either.

## 6. Data binding

The design never holds queries, addresses of the API or business data. Binding is by id:

| Bound to | How |
|---|---|
| Block | `part: 'table'` points to the block the page hands over |
| Column | Id in the page's column list. Heading and cell are defined together |
| Field | New optional `name` on `FormField`, equal to the form field's own name |
| Action | Id of a button the page already has. A design cannot add a new business action |
| Text with live values | A fixed list for each page, such as the customer name. No formulas |

The page's own column and field list stays the source. A design holds only the differences:

- An id the page does not have (any more) is skipped and listed in the page check.
- An id the design does not know is shown in its normal place. New features are never hidden by an old design. **As built, this holds for columns, inputs, values and buttons.** A whole optional part that a later update adds waits in the Add panel under *Parts of this page* ([U5](08-u5-record-pages.md), section 6).
- A column the user has no permission for stays hidden, whatever the design says.
- A field the form or the server requires cannot be hidden. The definition marks it and the server refuses the publish.
- Sent data does not change. A hidden optional field keeps its present value on edit pages.

## 7. Drawing a page

- `auth/me` gets one added field: the page ids with a published design and their version number. Pages without a design make no extra request and load no extra code.
- The design is read from `GET /api/v1/app-designs/{page}` by any signed-in user of the organization. It holds layout only.
- The renderer and its CSS load only for a page that has a design. The page shows its normal loading state until both are there, so the layout does not jump and typed text is not lost.
- If anything fails (missing design, missing required part, an error while drawing) the page is drawn as today and the error is reported.
- `?original=1` shows the original page, for support. A server setting turns all application designs off.
- Store colour names in a design (`theme:primary` and so on) are mapped to the admin tokens in light and dark mode.

### Windows opened from a page (U5b)

Added on 2026-12-26, when the step was built. Details: [report of U5b](09-u5b-windows.md).

- A window (a dialog such as *New customer*) is a small page of its own. It has its own entry in the page registry (`window.<module>.<name>`), its own parts and its own design document (`app:window.<module>.<name>`). The design of the page behind it does not hold it.
- It takes the address, the group and the permissions of the page it is opened from. Nothing new on the server: for the server a window is one more page in the list.
- Its parts are usually three: the title, the form, the buttons. The same rules apply as on pages: a needed input, the button that saves and the three parts stay.
- A window without a published design is drawn as today, with no extra element, request or code. With a design, the design is chosen when the window opens, from what `auth/me` said, and stays until the window closes.
- What a window shows is never a piece of the page's part it happens to be drawn in.
- On the canvas the page behind is loaded and the window stands open on it. It is reached from "Design a window of this page" in the account menu and from the list of page designs.
- Not in this step: questions to confirm (*Delete?*), windows of protected functions (they come with U8), windows of the point of sale and of the store.

## 8. Canvas

- The canvas for an admin page is the real admin page in the existing iframe, on a new admin route without top bar and menu. The admin app already serves this address, so the web server settings stay the same.
- It uses the designer's own sign-in, so it never shows data that person may not see.
- Detail and edit pages need a record. The editor asks for one and remembers it on that computer only.
- In the canvas the API client refuses every request that would change data. This is one check in one file, with a test. File downloads are blocked too.
- Clicks select parts and do not run page actions.

## 9. Editor changes

For every design, store and admin:

| Change | Remark |
|---|---|
| Rename and lock in Layers | Two optional values on an item |
| Ungroup | Reverse of the existing wrap |
| Search for a property | Over the existing panels |
| Reset style of a group or an element | Removes values, one undo step |
| Laptop width (1024 to 1279 px) | Optional. Old designs have no laptop values and look the same |
| Pressed and disabled style | Buttons and fields only |

For application pages only: a page picker in the builder, the *Parts of this page* list, and an item list for columns and fields (show, rename, move, width).

The brief asks for 11 property groups. The three tabs stay, and the groups become headings inside them. Data Binding and Validation show what a part is bound to and which rules apply, read only. **Done in [U5](08-u5-record-pages.md), section 1**, with a table of where each group is.

## 10. Database

**No new table, column or index.** `builder_documents.kind` is free text of up to 20 characters and `key` up to 120, unique for each organization. Designs are stored there and in `builder_versions`, never in business records.

| Change | How |
|---|---|
| New permissions `app_design.manage` and `app_design.publish` | Existing command `php artisan pos:permissions:sync`, which can be run again safely |
| New rows of kind `app` | Only when someone saves a design |
| One row of kind `app_styles` for an organization (U7) | Only when someone saves admin styles |

No SQL migration script is needed. Should a later step need one, it comes as a reviewed script with a rollback script, before anything is run.

**Rollback:** go back to the earlier code. It reads only the kinds it knows, so rows of kind `app` stay in the table and are ignored. Nothing has to be deleted.

Check before the release (read only, expected result 0):

```sql
SELECT count(*) FROM builder_documents WHERE kind = 'app' OR key LIKE 'app:%';
```

## 11. Permissions and safety

- `app_design.manage` edits drafts, `app_design.publish` publishes. The store permissions do not open admin designs, and the other way round. The review, schedule and take-over checks that use `storefront.publish` today are changed to look at the kind of document.
- A designer can only open the design of a page they may open themselves. This gives permission for each page without a new screen or table.
- Hiding something in a design is for looks only. It is not access control, and the editor says so.
- The server checks each draft: known page, known parts, allowed style values, required and protected parts. No scripts, no custom HTML, links only to `https` and to pages of the application.
- Designs belong to one organization. Tests cover that one organization cannot read or change the design of another.

## 12. Compatibility and moving pages over

- Saved store designs and their addresses do not change. New values are optional.
- Each page moves over in two steps. First the code gets ids with no visible change, and its existing tests must pass untouched. Then its design is switched on in the registry.
- *Reset to original design* unpublishes the design. The versions stay and can be restored.
- Tables get one shared component with a column list. It draws the same HTML as today, so tests and exports are not affected. **Changed in [U4](07-u4-list-pages.md):** the pages mark their parts and columns where they draw them, so no table had to be rewritten.

## 13. Roadmap

Each step ends with tests, documents and a check with the owner.

| Step | Content | Brief |
|---|---|---|
| **U1** | Base and one pilot page: page registry, `AppPage`, `app_part`, kind `app`, permissions, admin canvas with the write lock, publish and fallback. Pilot: **Customers** at all three levels | P0, P1 |
| **U2** | Level 1 for all other planned admin pages (172 in total with the pilot; built for 170, the two error log pages of the platform administrator cannot have a design) | P3 |
| **U3** | Editor items of section 9: rename, lock, ungroup, property search, reset, laptop, pressed and disabled style | P1 |
| **U4** | List pages, in groups by module (75 with the pilot; built for 74, the error log page cannot have a design) | P3 |
| **U5** | Create, edit and detail pages without protected functions (32), dashboards (2). Built for 33, the page of one error cannot have a design | P3 |
| **U5b** | Windows and forms opened from a page, such as *New supplier*. Split off from U5 when U4 and U5 were built. Pilot built: the two windows of Customers; the others follow in groups by module | P3 |
| **U6** | Settings, reports and other pages at level 2 (26, built as 29). Complete: the three [report pages of HR](13-u6-reports-hr.md); [supplier performance, stock valuation and the account ledger](14-u6-reports-2.md); [the reports overview, one report and the financial statements](15-u6-reports-3.md); [purchasing, inventory and accounting settings and the account mapping](16-u6-settings-1.md); [settings of HR, loyalty, tracking, product feeds and text messages](17-u6-settings-2.md); [shipping zones, menus, homepage and assistant](18-u6-settings-3.md); [store settings and theme](19-u6-settings-4.md); [organization, profile, webhooks, tills and payment methods](20-u6-settings-5.md) | P3 |
| **U7** | [Admin styles](21-u7-admin-styles.md): colours, corners, font, and looks for buttons, inputs, cards and tables, with light and dark. Built | P2 |
| **U8** | Protected pages (37; 5 of them were done in U6), one module at a time, POS last, with the windows of protected functions. [Accounting](22-u8-accounting.md) (3 pages, 3 windows) is built; 29 pages are left | P3 |
| **U9** | The remaining store pages (18), account order page first | P3 |

U3 and U9 do not depend on U1 and can be moved forward. Print pages and the receipt are decided after U8.

The pilot is Customers because it is a normal list page: filters, table, pages, export, and columns that depend on permission. If the pilot shows that the adapter costs too much for one page, we stop there and change the plan.

### Done means, for each page

1. With no design the page is the same as before, and its old tests pass unchanged.
2. Add, move, edit, hide and delete work in the canvas, and survive save, reload and publish.
3. Search, filters, paging, export and permissions work on the designed page.
4. It works at desktop, tablet and phone width, in light and dark, in English and Bangla.
5. A failing design shows the original page.
6. For pages with forms: server errors appear at the right field, and the data sent is the same as before.

## 14. Risks

| Risk | Level | Answer |
|---|---|---|
| Size: 172 admin pages planned, about 180 tables | High | Level 1 for all first. Levels 2 and 3 by module, and it can stop after any step |
| A design hides something staff need | High | Required and protected parts, page check, original page one click away |
| A write from the canvas | High | Lock in the API client, tested for each request type |
| Old designs after a code change | Medium | Ids with `was`, new items shown, page check lists the rest |
| Other sessions change the same builder files | Medium | Small steps. New code in its own folder where possible |
| Slower admin | Medium | No extra request or code without a design. Bundle size compared at each step |
| Two languages | Medium | Changed names have an English and a Bangla value, as in store designs |
| Different layouts for each role or branch | Not included | One design for each page and organization. Can be added later through the key |

## 15. Decisions needed

1. Approve the approach: one builder, document kind `app`, three levels.
2. Approve U1 with Customers as the pilot page.
3. Confirm that protected pages (POS, payments, stock, ledger, roles) allow names, help text and approved styles only.
