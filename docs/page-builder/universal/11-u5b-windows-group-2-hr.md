# Step U5b, second group: windows of HR

Date: 2026-12-26. Status: built and tested, not committed, waiting for acceptance. Follows the [pilot](09-u5b-windows.md), which says how a window gets a design and what the rules are, and the [first group](10-u5b-windows-group-1.md). Built in a second session beside the first group; the two touch three files together (section 4).

## 1. What works now

**Nine windows of HR can have a design of their own.**

| Window | Page it is opened from | Opened by | Blocks | Items |
|---|---|---|---|---:|
| Employee: new and edit | Employees | *New employee*; *Edit* on an employee's page | Title, Personal, Job, Salary payment, buttons | 31 |
| Employee leaves the company | One employee | *Leave company* | Title, form, buttons | 7 |
| New salary | One employee | *New salary from a date* on the *Salary* tab | Title, form, buttons | 14 |
| Shift: new and edit | Shifts | *Add shift*, the pencil in a row | Title, form, buttons | 11 |
| Leave request | My leave | *Request leave* | Title, form, buttons | 9 |
| Leave request for an employee | Leave requests | *Request for staff* | Title, form, buttons | 10 |
| Holiday: new and edit | Holidays | *Add holiday*, the pencil in a row | Title, form, buttons | 7 |
| Many holidays at once | Holidays | *Add many* | Title, form, buttons | 6 |
| New payroll run | Payroll | *New run* | Title, form, buttons | 9 |

What can be done in each is what the pilot has: own words and help texts in English and Bangla, another order, leaving an input out, the share of the row an input takes, own words for the buttons, own style and own texts between the blocks.

**The employee's window has three blocks.** *Personal*, *Job* and *Salary payment* are parts of the window, so a design can move a whole block, give each its own style and its own heading, and leave *Salary payment* out. They stay one form: *Save* sends all three.

**What a window needs stays.** The server refuses a design that leaves out:

| Window | Needed |
|---|---|
| Employee | Name, phone, branch, employment type, joining date; the blocks *Personal* and *Job* |
| Leaves the company | Last day, resigned or terminated, reason |
| New salary | From which date, basic salary |
| Shift | Name, code, start, end |
| Leave request | Leave type, from, to (and the employee, when it is for an employee) |
| Holiday | Date, name |
| Many holidays | The lines |
| New payroll run | Branch, run type, month |

**Without a published design nothing changes** in any of them: the same window, no request, no code more.

## 2. The points of "done"

| Point | Met | How it was checked |
|---|---|---|
| 1. Same as before without a design; old tests pass unchanged | Yes | All frontend tests. Unit test: the employee's window has no element of a design and makes no request |
| 2. Rename, help text, move, leave out | Yes, in unit tests | Employee (block by block), holiday, leave request. Not walked in a browser |
| 3. Permissions | Yes | Server test: to design a window takes the permission of its page |
| 4. Desktop, tablet, phone; light and dark; English and Bangla | Not checked for these nine | The pilot's browser walk covers the way it works; no browser walk was run in this step |
| 5. A failing design shows the original | Yes | Unit test: an employee design without the block *Job* |
| 6. Forms: errors at the right input, same data sent | Yes | Unit tests: the employee's window sends the same with and without a design; an input the design leaves out comes back with the server's message; the holiday sends the same |

## 3. How it was checked

| Check | Result |
|---|---|
| Type check | 0 errors |
| Lint | Passes; no warning in the HR files |
| All frontend tests | 5,266 pass, 4 skipped, 0 fail (before the last test and the two lines for the canvas were added) |
| HR tests, marks and list of pages, after the last change | 205 pass |
| New `hr-windows.test.tsx` | 8 tests: each window is a window of its page; the employee without a design, with one, with a refused input, with a design that lacks a block; the holiday on its page; the leave request on its two pages; the windows open on the canvas |
| Marks in the code against the definitions (`page-marks.test.ts`) | 130 pass, the nine windows included |
| HR tests on designed pages (`DESIGNED=1`) | 68 pass (before the canvas test was added) |
| Server test `AppPageDesignsU5bHrTest`, PostgreSQL 18 | 4 tests, 201 checks: each window is designed and goes live; what the employee's window needs; who may design; each window's form sent empty asks only for what is marked as needed |
| Formatting of the server test (Pint) | Passes |
| Build | Passes |
| Browser walk | Not run |

## 4. What changed in the code

| Piece | Where |
|---|---|
| The nine definitions | `frontend/src/features/hr/components/hr-windows.design.ts` (new) |
| The marks | `features/hr/components/employee-form.tsx`, `leave-request-dialog.tsx`, `salary-tab.tsx`; `features/hr/pages/employee-page.tsx`, `holidays-page.tsx`, `leave-pages.tsx`, `payroll-runs-page.tsx`, `shifts-page.tsx` |
| Tests | `features/hr/hr-windows.test.tsx`, `backend/app/Modules/Storefront/Tests/Feature/AppPageDesignsU5bHrTest.php` (both new) |
| Shared with the first group, nine lines each | `features/app-designs/windows.ts`, `features/app-designs/page-marks.test.ts`, `backend/app/Modules/Storefront/Domain/Builder/app-pages.json` (generated) |

Three things differ from the windows before:

1. **A form over several parts in a window.** The employee's form is a `PageForm` with three `PagePart`s. Its heading lines moved out of the grid of inputs; the note on required inputs now stands inside the form, so it scrolls with it.
2. **One window on two pages.** The leave request takes its id from the page (`window` on `LeaveRequestDialog`), as the shared window for a small record does: *My leave* and *Leave requests* each have their own design, the second with the input for the employee.
3. **Open on the canvas.** A window that is drawn only when it opens (the employee, the leave request, the payroll run) is drawn on its canvas too; the employee's page shows the *Salary* tab on the canvas of the salary window.

Select boxes in these windows now take their accessible name from the label the design gives.

## 5. Good to know, and limits

- **Any signed-in member of staff can fetch a published design** of a window, as of a page: it holds layout and words only. The permission of the page decides who may design it.
- **The payroll run** is on its page only once *New run* is pressed, so with a published design it shows grey lines for a moment at its first opening. The other eight open with their inputs at once.
- **The count of days** below *Half day* in a leave request always shows, also when a design leaves the tick box out.
- The gross in the salary window is counted from the inputs above it; it can be renamed, moved and left out.
- The bundle sizes were not measured in this step.

## 6. Not in this group

| Window | Why | Comes with |
|---|---|---|
| Give an advance, one advance | Pays money out | U8 |
| Pay a payroll run | Pays money out; its page is protected | U8 |
| Approve or reject a leave request | An approval | U8 |
| Clock in and out, import punches | Attendance is protected | U8 |
| Roster | Protected | U8 |
| Leave type | Its page (HR settings) has no design yet | U6 |
| Departments and designations | A list with one input, no form with buttons | Open: decide whether it is worth a design |

## 7. Update on a server

No migration, no new permission, no new setting. Backend and frontend together, then the usual cache steps and the frontend build.
