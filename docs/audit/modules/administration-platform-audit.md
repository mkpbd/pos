# Module audit 16: Administration & Platform

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `9c288e87`)
- **Status:** audited; rows 1–2 approved and implemented (section 8), not committed.
- **Method:** I read the code by risk area: privilege escalation, branch scoping, sign-in, outbound HTTP, secrets and logs. I then ran a throw-away probe test on `pos_test` (not committed; output in `.claude/reports/audit-admin-probe.log`). I did not test in a real browser because Playwright is off unless requested.

## 1. Scope

| Layer | Files |
|---|---|
| Routes | `branches` and `branches/{id}/stores`; `users` (plus unlock, two-factor reset, PIN clear); `roles`, `permissions`; `organization`, `settings/alerts`; `sms/*`; `webhooks/*`; `audit-logs`; `auth/*` (login, two-factor, register, tokens, forgot / reset / change password, PIN, login activity); `profile/*`; `notifications/*`; `platform/organizations*`, `platform/system/*` (status, backups, failed jobs, errors, mail test); `geo/*` |
| Backend read | `Users`: `PrivilegeEscalationGuard`, `AssignUserAccess`, `CreateUser`, `UpdateUser`, `UserController` (`assertVisible`), `User::accessibleBranchIds / workableBranchIds`, `SystemRole`. `Authentication`: `TokenController` / `DeviceSignIn`, `PasswordController`, `ResetPassword`, `RegistrationController`. `Organizations`: `ResolveTenant`, routes. `Branches`: `BranchController`, `StoreController`. `Webhooks`: `WebhookClient`, `DeliverWebhookJob`. `Sms`: `HttpSmsGateway`, `SaveSmsSettingsRequest`, `SmsSettingsController`, `OtpCodes`, `SendTestSms`, `SmsMessageController`. `Audit`: `AuditLogController`, `DatabaseAuditTrail`. `Notifications`: `NotificationController`. Route files of all of these |
| Frontend read | Route guards in `app/routes.tsx`; `features/users`, `roles`, `branches`, `audit` (audit log, sign-ins), `sms` (message log), `i18n/api-errors.ts`, `i18n/{en,bn}/errors.ts` |

## 2. What is already in good shape

- **Every admin route has a permission check.** Each route has `can:` middleware, either on the route or on its group. `platform/*` requires a platform admin, and webhooks need `webhooks.manage`.
- **Privilege escalation is blocked.** Nobody can hand out a permission they don't hold. This covers role permissions, roles given to users, roles given in a branch (checked against the actor's permissions in that branch) and per-user overrides. Nobody can manage a user more powerful than themselves, and platform admins can be managed only by platform admins. An Organization Admin cannot have permissions blocked. `is_platform_admin` cannot be mass-assigned. Admins cannot change their own roles or status. All of this is tested.
- **Branch scope for user managers.** A manager limited to some branches sees only users of those branches (others answer 404). They can give memberships and branch roles only in their own branches, and memberships elsewhere are kept on save. A user with no membership gets no branch at all, not every branch.
- **Sign-in.**
  - Device tokens require the two-factor code when the account uses two-factor sign-in, or when the organization requires it.
  - A password reset deletes all tokens and sessions. Changing a password signs out the other sessions and devices.
  - Deactivating a user deletes their tokens, and `ResolveTenant` refuses inactive users and suspended organizations on every request.
  - Sign-in routes are throttled. Public registration is off unless `POS_REGISTRATION_ENABLED=true`.
- **Outbound HTTP.** Webhooks and the SMS gateway go through the shared host guard: https, public addresses only, and the checked IP is pinned so DNS rebinding can't redirect the request. Redirects are not followed.
- **Secrets.** Webhook payloads are signed. The SMS API key is never returned (only `api_key_set`) and never logged. One-time login codes are stored masked (`••••••`) in the SMS log.
- **Notifications** are read and marked only through the user's own notifications.
- **Platform system tools** (backups, failed jobs, error events, mail test) are platform-admin only. The mail test is throttled.

## 3. Findings

### AP-01: Low (correctness). The audit log's date filter uses UTC days, not the shop's day

The audit log filters `from` / `to` by UTC calendar days (`created_at >= '2026-12-22'`). The shop's day is its organization timezone (`Asia/Dhaka` by default, UTC+6). The sales, returns, payments and web-order lists already use that timezone. So an audit entry made between midnight and 06:00 Dhaka time is listed under the **previous** day. A filter for "22 December" misses it, and the export with that filter misses it too. This matters when someone checks "what happened on day X" (voids, price changes, user changes).

**Evidence** (probe; organization timezone `Asia/Dhaka`; one audit entry at 2026-12-21 20:30 UTC = 22 Dec 02:30 Dhaka time):

```
filter day 2026-12-22 → 0 rows
filter day 2026-12-21 → 1 rows
```

The SMS message log API (`GET /sms/messages?from&to`) builds its days the same way. Its page has no date filter, so only API users are affected.

**Root cause:** `AuditLogController::index` compares the raw date string, and `SmsMessageController` uses `now()->parse($v)->startOfDay()` (UTC). `SaleController` and the others convert from the organization's timezone.

**Fix:** use the organization's timezone for both, the same way as `SaleController`: `Carbon::parse($date, $timezone)->startOfDay()->setTimezone(config('app.timezone'))`. Same parameters and response; no DB change.

*Seen outside this module, not fixed here:* the stock movements list (`Inventory\StockController`, module 4, closed) filters `from` the same UTC way. If you want it fixed, it would be a one-line follow-up.

### AP-02: Low (i18n). In Bangla, some refusals give the wrong reason

The app translates an error by its code. Two admin codes are sent with several different messages, but each has only one Bangla text:

| Code | English messages (shown as sent) | Bangla shows for all of them |
|---|---|---|
| `PRIVILEGE_ESCALATION` | "You cannot grant permissions you do not have yourself." · "You cannot assign branches you cannot access." · "You cannot assign roles in a branch you cannot access." · "Platform administrators can only be managed by platform administrators." | "নিজের নেই এমন অনুমতি অন্যকে দেওয়া যায় না।" (you cannot grant permissions you do not have) |
| `SMS_UNAVAILABLE` | "Switch SMS on and finish the gateway settings first." (the admin's *Send test*) · "Text messages are not available right now." | "এই মুহূর্তে SMS পাঠানো যাচ্ছে না।" (SMS cannot be sent right now) |

So a Bangla-speaking manager who picks a branch outside their own is told they lack a *permission*. A Bangla-speaking admin testing unfinished SMS settings is told SMS is down, not that the settings are incomplete. English users see the right text. I found this from the code (`errorMessage` in `i18n/api-errors.ts` and the four guard messages) and did not run it in a browser.

**Fix:**
- Backend: each of these refusals adds `details.reason`:
  - `PRIVILEGE_ESCALATION`: `permissions`, `branches`, `branch_roles` or `platform_admin`;
  - `SMS_UNAVAILABLE` from *Send test*: `not_configured`.
- Frontend: `errorMessage` first looks for `errors.<CODE>.<reason>` and falls back to `errors.<CODE>`.
- Add English and Bangla texts for each reason.

Codes, status codes and English messages stay the same, so API clients see no change. No DB change.

## 4. Not issues (checked and ruled out)

- **Lost list filters (the pattern fixed in modules 9–15):** the admin lists here (users, branches, roles, audit log, sign-ins, SMS log) open their details in dialogs on the same page, so nothing is lost.
- **Audit log scope:** it is organization-wide for holders of `audit.view` (Organization Admin, Accountant). That is a governance view. Most entries have no branch (`branch_id` is the request's branch context), so the log could not be reliably scoped by branch anyway. The Accountant can already see payroll, so its payroll entries reveal nothing new.
- **SMS log for branch managers (`sms.view`):** it holds customers' numbers and order texts, which those managers already see in customers and orders. One-time codes are masked.
- **Notifications:** scoped to the signed-in user.
- **Branch editing:** `branches.manage` is held only by the Organization Admin; a store change also checks branch access.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | DB change |
|---|---|---|---|
| 1 | AP-01 | Audit log and SMS log date filters use the organization's day. Tests. | None |
| 2 | AP-02 | `details.reason` on the `PRIVILEGE_ESCALATION` and the *Send test* `SMS_UNAVAILABLE` refusals; Bangla and English texts per reason; `errorMessage` uses them. Tests. | None |

## 6. Baseline test results (executed 2026-12-22, before any change)

| Check | Result | Log |
|---|---|---|
| Backend Branches, Users, Organizations, Sms, Webhooks, Audit, Authentication, System, Notifications, Geography (`pos_test`) | 287 passed (2748 assertions) | `.claude/reports/audit-admin-phpunit.log` |
| Vitest users, roles, branches, audit, sms, webhooks, notifications, organization, platform, system, profile, auth, `i18n/api-errors` | 154 passed (44 files) | `.claude/reports/audit-admin-vitest.log` |
| Probe (throw-away, not committed) | 1 passed; output above | `.claude/reports/audit-admin-probe.log` |

The first backend run had 17 errors, all in `System` tests ("relation users does not exist"). My probe had reset `pos_test` while that run was going. `System` alone then passed 61 of 61 (`audit-admin-system-rerun.log`), and the full set above was run again cleanly.

Not run: Playwright (off by default). Not tried in a real browser.

## 7. Open items needing a decision

1. AP-01: should the stock movements list (module 4, closed) get the same one-line fix in this change, or stay as a noted follow-up?
2. AP-02: is the generic `errors.<CODE>.<reason>` lookup acceptable? Its only effect is to pick a more specific Bangla text when the server sends a reason.

## 8. Implementation results (rows 1–2, 2026-12-22)

Open items decided:
1. The stock movements list (module 4) is **not** changed here. Module 4 is closed, and the brief says not to change unrelated modules, so it stays a noted follow-up. *Update:* fixed afterwards at the user's request (`MovementDayFilterTest`; CHANGELOG "Inventory: audit follow-up").
2. The `errors.<CODE>.<reason>` lookup is used.

| Finding | As built | Main files |
|---|---|---|
| AP-01 | The audit log (`GET /audit-logs`, its page and its export) and the SMS log (`GET /sms/messages`) turn `from` / `to` into the organization's days: `Carbon::parse($date, $timezone)->startOfDay()` converted to UTC, with `to` exclusive of the next day. This is the same rule as the sales, payments and web-order lists. The timezone comes from the shared `DocumentLetterhead` contract, so Audit and Sms take no new module dependency. Parameters and response are unchanged. | `backend/app/Modules/Audit/Presentation/Http/Controllers/AuditLogController.php`, `Sms/Presentation/Http/Controllers/SmsMessageController.php` |
| AP-02 | `PrivilegeEscalationGuard` adds `details.reason` to every refusal: `permissions`, `branches`, `branch_roles` or `platform_admin`. *Send test* adds `reason: not_configured` to its `SMS_UNAVAILABLE`. Code, status and English message are unchanged; existing details such as `permissions`, `branch_id` and `branch_ids` stay. In the app, `errorMessage` uses `errors.<CODE>.<reason>` when that text exists, else `errors.<CODE>` as before. English and Bangla texts were added for the five reasons. | `Users/Application/Services/PrivilegeEscalationGuard.php`, `Sms/Application/Actions/SendTestSms.php`; `frontend/src/i18n/api-errors.ts`, `i18n/{en,bn}/errors.ts` |

| Check | Result | Log |
|---|---|---|
| New `Audit/Tests/Feature/AuditLogDayFilterTest` (2 tests). Entries at Dhaka 21 Dec 23:59, 22 Dec 00:00, 22 Dec 23:59:59 and 23 Dec 00:00: the day 22 Dec gives exactly the two inside it. *From* 22 Dec gives the last three; *to* 22 Dec gives the first three. The CSV export with the same filter has 2 rows. The SMS log gives the same two for 22 Dec. | 2 passed | `.claude/reports/fix-ap-phpunit-new.log` |
| New `Users/Tests/Feature/EscalationReasonsTest` (2 tests). A role with a missing permission gives reason `permissions` (with `permissions`); a branch outside the manager's gives `branches` (with `branch_ids`); a branch role there gives `branch_roles` (with `branch_id`). Each keeps its English message, and no user is created. A platform administrator gives `platform_admin`. *Send test* before SMS is set up gives `SMS_UNAVAILABLE` with `not_configured` and its message. | 2 passed (with the file above: 4 tests, 33 assertions) | `fix-ap-phpunit-new.log` |
| Pint (Audit, Sms, Users) | passed | `fix-ap-pint.log` |
| Backend Users + Authentication + Audit + Sms + Branches + Organizations (`pos_test`, after Pint) | 218 passed (1922 assertions) | `fix-ap-phpunit.log` |
| New `i18n/error-reasons.test.ts` (2 tests). In Bangla, each of the five reasons shows its own text; no reason or an unknown reason shows the code's text, as before. English shows the server message. | passed (i18n: 17 passed, 4 files) | `fix-ap-vitest-new.log` |
| Frontend typecheck, lint | 0 errors (lint: 1 warning, already there before, in `store-builder/inspector/content-forms.tsx`) | `fix-ap-tsc.log`, `fix-ap-lint.log` |
| Full vitest | 4433 passed, 3 skipped (569 files) | `fix-ap-vitest-full.log` |
| Build | ok | `fix-ap-build.log` |

No DB change and no migration. No new error code, so `backend-error-codes.txt` is unchanged. Docs: CHANGELOG, `docs/API_DOCUMENTATION.md` (the `PRIVILEGE_ESCALATION` row, `/audit-logs`, `/sms/messages`). Not run: Playwright (off by default). Not tried in a real browser.
