# UI/UX improvement 16: Administration & Platform

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `9cb4f6e8`)
- **Status:** rows 1–4 approved and implemented (2026-12-23); not committed yet. Results in section 8.
- **Scope of this pass.**
  - Set-up pages: branches and stores, users, roles and the permission matrix, organization settings (details, two-factor policy, alerts, AI), SMS, webhooks.
  - Oversight pages: audit log, sign-ins, system status and errors, platform organizations.
  - Personal pages: profile (password, till PIN, two-factor).
  - Sign-in pages (login, register, password reset, two-factor) were only counted, not redesigned: they are short, standard forms.

  The work these pages are used for: **set up branches and people → decide who may do what → configure the organization and its messages → watch what happens**.
- **Method:**
  - I counted, per file, the shared helpers the 76 non-test files of the 13 feature folders use: `UnsavedGuard`, required marks, the outside-click guard, `ConfirmDialog`, empty states, unsaved-state tracking.
  - I read the permission matrix, the organization and SMS pages and their cards, and the branch, store, user, role, copy-role, webhook, provision, till PIN and mail-test windows; I checked every list's empty state.
  - Click counts come from the UI code. No real browser (no Playwright without your go-ahead), so responsive and visual checks are "not done".

## 1. Pages and who uses them

| Page | Route | Permission | Used for |
|---|---|---|---|
| Branches (and stores) | `/branches` | `branches.view` | branches, their stores, receipt texts |
| Users | `/users` | `users.view` | people, roles per branch, overrides |
| Roles | `/roles` (`?view=matrix`) | `roles.view` | roles as cards, or every permission × role |
| Organization | `/organization` | `organization.view` / `ai.manage` | details, two-factor policy, alerts, AI |
| SMS | `/settings/sms` | `sms.view` | gateway, test, templates, message log |
| Webhooks | `/settings/webhooks` | `webhooks.manage` | endpoints and deliveries |
| Audit log, sign-ins | `/audit-log`, `/audit-log/sign-ins` | `audit.view` | who did what |
| System status, errors | `/system-status`, `/errors` | admins | health, backups, failed jobs, errors |
| Platform organizations | `/platform/organizations` | platform admin | provision shops |
| Profile | `/profile` | everyone | password, till PIN, two-factor |

## 2. What already works well (keep it)

- **Risky changes ask first** (6 files use `ConfirmDialog`): deactivating users, a stricter two-factor policy, switching SMS gateway mode, deleting webhooks, restoring backups, retrying / dropping failed jobs.
- **Settings know when they are changed:** the organization form, alerts, two-factor policy, AI settings, SMS gateway and templates keep *Save* (and *Discard*) off until something changes.
- **The permission matrix** marks each changed cell, counts unsaved roles, saves them together, keeps the failed ones with their reason, and stays mounted when switching to the cards view.
- **Lists have empty states** (14 files) that already speak of filters where there are filters (users, audit log, sign-ins, system errors, SMS log, branches).
- **The two-factor set-up window** already ignores outside clicks (losing the QR step would be costly).

Before this pass: `UnsavedGuard` in 0 files, required marks in 0 fields, outside-click guard in 1 window.

## 3. Usability problems found

### UX-AP-01: Medium. Unsaved permission changes are lost on leaving the roles page

**Where:** roles → permission matrix.

**Problem.**
- An admin may tick and untick permissions for several roles ("3 roles with unsaved changes") before *Save changes*.
- A sidebar link, Back or closing the tab drops all of it without a word. The page itself says how much is unsaved, but nothing stops leaving.

**Proposal.**
- The shared `UnsavedGuard` while any role has unsaved changes. Saving or *Discard* clears it.

| | Before | After |
|---|---|---|
| A link with unsaved matrix changes | all lost, no warning | asked first |

### UX-AP-02: Medium. Organization and SMS settings are lost on leaving

**Where:** organization (details form, two-factor policy, alerts, AI settings); SMS (gateway with its credentials, message templates).

**Problem.**
- Each of these forms knows it has unsaved changes, but the pages do not ask before a link, Back or closing the tab. Typed gateway credentials or rewritten templates are lost.

**Proposal.**
- One `UnsavedGuard` per page that asks while any of its forms is changed, through the shared `lib/dirty-parts.ts` from module 12. Each form reports the unsaved state it already computes; save rules do not change.

| | Before | After |
|---|---|---|
| A link with a changed setting or template | lost, no warning | asked first |

### UX-AP-03: Medium. Set-up windows close on a stray click and lose their work

**Where:** user (name, email, password, roles, branches, roles per branch, permission overrides), role (name, description, the full permission list), branch, stores panel, copy role, webhook endpoint, provision organization, till PIN (set / remove), mail test.

**Problem.**
- A click just outside the window closes it. The user and role windows are long (`90svh`), with dozens of ticks; closing loses them all.

**Proposal.**
- A click outside does nothing in those windows and the stores panel (as in modules 5–15). *Cancel*, × and Esc still close them.

| | Before | After |
|---|---|---|
| Stray click outside a half-filled user / role | all lost | window stays |

### UX-AP-04: Low. Required fields are not marked

**Where:** branch, store, user, role, webhook endpoint.

**Problem.**
- These forms mix required and optional fields (a branch needs a code and a name, not an e-mail; a user needs a name, e-mail, password and a role, not a phone) and say so only after *Save*.

**Proposal.**
- The shared required marks and the "Fields marked * are required." note:
  - branch and store: *Code*, *Name*;
  - user: *Name*, *Email*, *Password* (new user only), *Roles*;
  - role: *Name*;
  - webhook endpoint: *URL*, *Events*.
- Forms where every field is required (provision organization, till PIN, mail test, copy role) and the sign-in pages stay as they are.

| | Before | After |
|---|---|---|
| Required fields marked | 0 of 11 | 11 of 11 |

## 4. Not reviewed in this pass, and considered but not proposed

- **Not reviewed in depth:** the sign-in pages, notifications, translations (a shared component already used by modules 1–14), the system status cards beyond their confirms. I make no claim about them beyond the counts above.
- **Considered, not proposed: a leave guard on the profile password form.** Passwords are short, and keeping typed passwords around is not wanted.
- **Considered, not proposed: list empty states.** They already say "Nothing matches these filters" or similar where filters exist.
- **Considered, not proposed: a confirm before saving the permission matrix.** The changed cells are highlighted and counted, and *Discard* exists until then.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | Files | Risk |
|---|---|---|---|---|
| 1 | UX-AP-01 | `UnsavedGuard` while the matrix has unsaved roles | `roles/components/permission-matrix.tsx` | low |
| 2 | UX-AP-02 | page guard fed by each form's unsaved state | `organization/pages/organization-page.tsx`, `organization/components/security-card.tsx`, `alerts-card.tsx`, `ai/components/ai-settings-card.tsx`, `sms/pages/sms-page.tsx`, `sms/components/gateway-card.tsx`, `templates-card.tsx` | low |
| 3 | UX-AP-03 | no close on outside click: 9 windows + stores panel | `users/components/user-form-dialog.tsx`, `roles/components/role-form-dialog.tsx`, `copy-role-dialog.tsx`, `branches/components/branch-form-dialog.tsx`, `stores-sheet.tsx`, `webhooks/components/endpoint-dialog.tsx`, `platform/pages/platform-organizations-page.tsx`, `profile/components/till-pin-card.tsx`, `system/components/mail-test-dialog.tsx` | low |
| 4 | UX-AP-04 | required marks + note | `branch-form-dialog.tsx`, `stores-sheet.tsx`, `user-form-dialog.tsx`, `role-form-dialog.tsx`, `endpoint-dialog.tsx` | low |

All rows are frontend only: no API, database, permission or security-policy change. Nothing is saved for the user. Each row gets a test; the existing tests must stay green.

## 6. Baseline and verification

- Baseline before any change: the 13 feature folders: **47 test files, 179 tests passed** (`.claude/reports/uxap-baseline-vitest.log`, HEAD `9cb4f6e8`).
- Planned checks after the change:
  - typecheck, lint, build;
  - the new tests, and the same tests with the fixes removed (they must fail);
  - the module tests and the full Vitest suite (`--maxWorkers=4`).

  Browser checks: not done unless you ask (no Playwright).

## 7. Decisions taken while implementing

- **Permission matrix (UX-AP-01).** `UnsavedGuard` is on while any role has unsaved ticks. Switching to the cards view with `?view=` stays on the same page, so it is not blocked. *Save* and *Discard* are unchanged.
- **Organization and SMS pages (UX-AP-02).** Each page has one guard; react-router allows one blocker per router. The forms report their own unsaved state through the shared `lib/dirty-parts.ts` (as on earlier modules):
  - Organization: details, two-factor policy, alerts, AI;
  - SMS: gateway, templates.

  A form that the user may only view never reports unsaved changes.
- **Outside click (UX-AP-03).** The 9 windows ignore a click outside them; *Cancel*, the X and Escape still close them. The stores panel ignores it only while a store form is open, so a plain list still closes as before.
- **Required marks (UX-AP-04).** 11 fields, each with the "Fields marked * are required." note:
  - branch code and name;
  - store code and name;
  - user full name, e-mail, roles, and the password (new users only; on edit it stays optional);
  - role name (not on read-only built-in roles);
  - webhook address and events.

  The roles mark is hidden when users edit themselves, since they cannot change their own roles.
- **Not changed:** any API, payload, permission, validation rule or security policy. Nothing is saved for the user.

## 8. Results and checks

Files changed (17 + 1 test):
- `roles/components/permission-matrix.tsx`, `role-form-dialog.tsx`, `copy-role-dialog.tsx`;
- `organization/pages/organization-page.tsx`, `organization/components/security-card.tsx`, `alerts-card.tsx`;
- `ai/components/ai-settings-card.tsx`;
- `sms/pages/sms-page.tsx`, `sms/components/gateway-card.tsx`, `templates-card.tsx`;
- `users/components/user-form-dialog.tsx`;
- `branches/components/branch-form-dialog.tsx`, `stores-sheet.tsx`;
- `webhooks/components/endpoint-dialog.tsx`;
- `platform/pages/platform-organizations-page.tsx`;
- `profile/components/till-pin-card.tsx`;
- `system/components/mail-test-dialog.tsx`;
- new test `organization/ux-ap-admin.test.tsx` (7 tests).

All paths are under `frontend/src/features/`.

| Finding | Before | After (as built) |
|---|---|---|
| UX-AP-01 | leaving the matrix drops unsaved ticks silently | "Leave without saving?" |
| UX-AP-02 | leaving organization or SMS settings drops edits silently | one guard per page, fed by 4 and 2 forms |
| UX-AP-03 | 0 of 9 windows + stores panel kept open on an outside click | 9 of 9 + panel (while a store form is open) |
| UX-AP-04 | required fields marked: 0 of 11 | 11 of 11, with the note |

Checks run (logs in `.claude/reports/`):

| Check | Result | Log |
|---|---|---|
| `npm run typecheck` | exit 0 | `uxap-typecheck.log` |
| `npm run lint` | exit 0 (one older warning in `store-builder`, not this change) | `uxap-lint.log` |
| `npm run build` | exit 0 | `uxap-build.log` |
| new tests | 7 passed | `uxap-vitest-new.log` |
| new tests, fixes stashed | 6 failed; the "nothing changed, leaves at once" test passed (as it should) | `uxap-vitest-without-fix.log` |
| new tests, only the outside-click guards removed | the 3 outside-click tests failed | `uxap-vitest-without-outside.log` |
| module tests | 54 files, 230 passed. Baseline: 47 files, 179, without `ai`; this run adds `ai` and the new file | `uxap-vitest-module.log` |
| full Vitest `--maxWorkers=4` | 584 files passed, 1 skipped; 4533 tests passed, 3 skipped (module 15: 4526) | `uxap-vitest-full.log` |

Not done: real-browser and responsive checks (no Playwright without your go-ahead).
