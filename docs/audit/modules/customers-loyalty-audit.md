# Module audit 6: Customers, Loyalty & Gift cards

- **Date:** 2026-12-21 · branch `phase-8-ai` (HEAD `40156e9b`)
- **Status:** fix plan rows 1–4 **implemented** on 2026-12-21 (key optional; over-deductions refused). See section 8.
- **Method:** I read the code. I confirmed CL-01, CL-02 and the facts behind CL-03 with a throwaway probe test on `pos_test`; the probe lives outside the repository and its output is in `.claude/reports/audit-customers-probe.log`. CL-03 (the warning) and CL-04 come from reading the frontend code. I did not test in a real browser because Playwright is off unless requested.

## 1. Scope

| Layer | Files |
|---|---|
| Routes | Customers (`customers`, `customer-groups`, archive and restore, due reminder), Loyalty (`loyalty/settings`, `loyalty/customers/{id}/adjust`), StoredValue (store credit top-ups, withdrawals and adjustments; gift card sell, voucher issue, lookup and void) |
| Backend read | `LoyaltyController::adjust`, `PointsLedger::post`, `PointsExpiry`, the loyalty migrations (balance comment), `ArchiveCustomer`, `EloquentCustomerDirectory::find`, `SendDueReminder` and its rate limit, `AdjustStoreCredit`, `MoveStoreCreditMoney`, `StoreCreditLedger`, `VoidGiftCard`, `GiftCardBook` (locks), customer unique indexes |
| Frontend read | `loyalty/api.ts` (`useAdjustPointsMutation`), `customers/pages/customers-page.tsx` (list, archive dialog, restore), `customers/components/due-reminder-actions.tsx`, `gift-cards/api.ts` and `gift-cards/pages/gift-cards-page.tsx`, `loyalty/pages/loyalty-page.tsx` |

## 2. What is already in good shape

- **Store credit and gift cards** require an `Idempotency-Key` on every money route (top-up, withdrawal, adjustment, sell, voucher). Balances are checked again under a row lock (`INSUFFICIENT_STORE_CREDIT`). Gift cards are locked by id or by code hash. Lookups are rate-limited (`throttle:gift-card-lookup`), and codes are stored hashed (only the last 4 digits are shown).
- **Gift card void** has no key but is safe: the card is locked, and a second void is refused (`GIFT_CARD_INVALID`, "already void").
- **Customers:** unique indexes on code and phone per organization, among active customers. A retried create with a phone is refused, not duplicated. Restore refuses a phone now used by another customer (`PHONE_IN_USE`).
- **Archived customers' dues stay collectable:** the customer directory reads archived customers too, so `POST /customer-payments` still works after archiving. The probe collected 100 against an archived customer.
- **Due reminder SMS:** the button is disabled while sending, and the route is rate-limited to 10 a minute per user.
- **Points ledger** locks the customer's points account on every posting.

## 3. Findings

### CL-01: Medium. A loyalty points adjustment sent twice is booked twice

`POST /loyalty/customers/{id}/adjust` has no idempotency middleware, and `useAdjustPointsMutation` sends no key. Points have a cash value (`point_value`), so a lost response followed by a retry gives the customer twice the goodwill.

**Probe (`pos_test`):** +40 points sent twice with the same `Idempotency-Key`:

```
C1 first=201 bal=40 second=201 bal=80 replayed=no
```

- **Root cause:** the adjust route was left out when keys were added to the money routes; the store credit adjustment route next to it has one.
- **Fix:** `idempotent:optional` on the route. `useAdjustPointsMutation` keys by payload with the shared `useIdempotencyKey()`, as the inventory and hold hooks do.
- **Files:** `Loyalty/Presentation/Routes/api.php`, `frontend/src/features/loyalty/api.ts`, plus a feature test and a hook test.

### CL-02: Low. A manual deduction can take more points than the customer has

A manual adjustment of −500 on a balance of 80 was accepted, and the balance became −420:

```
C2 status=201 balance=-420
```

A negative balance is allowed **by design** in one case. The migration notes say it "may go negative when points earned on returned goods were already spent", and returns do that automatically. A manual deduction has no such reason. A typo (−500 for −50) silently puts the customer in debt, and later purchases earn nothing visible until the debt is paid off.

- **Fix:** refuse a manual deduction larger than the balance, with 422 `INSUFFICIENT_POINTS` ("Rina has 80 points"), checked under the account lock. Returns and expiry are unchanged.
- **Files:** `LoyaltyController::adjust` or `PointsLedger`, plus a test.

### CL-03: Low (UX). Archiving a customer who owes money or holds store credit gives no warning

The archive dialog says only: "Archived customers cannot be selected at the till. Their phone number becomes available again." The probe archived a customer owing 700.00 without any warning, and the customer then disappeared from the active list. Their due can still be collected, but nobody is reminded that it is there.

- **Fix:** the archive dialog shows the customer's due and store-credit balance when either is not zero. Both are already loaded for the list row. This is the same warning the suppliers list got (SU-03). Archiving is not blocked.
- **Files:** `customers/pages/customers-page.tsx`, i18n en/bn, plus a test.

### CL-04: Low (UX). Customer and gift card lists forget their filters on reload

`customers-page.tsx` (search, group, archived, page) and `gift-cards-page.tsx` (search, status, kind, page) keep their filters in component state. Both open details in a side sheet, so only a reload or a shared link loses them, as on the layaways page.

- **Fix:** use the `useUrlFilters` hook added in audit 5 (PS-02).
- **Files:** the two pages, plus tests.

## 4. Not issues (checked and ruled out)

- **A gift card void sent twice:** locked, and the second one is refused. Nothing changes twice.
- **A retried customer create:** refused by the phone unique index when a phone is given. A customer without a phone could be created twice. That is a visible, harmless duplicate that can be archived, so I propose no fix.
- **A due reminder sent twice:** the button is disabled while sending and the route is rate-limited. A per-customer cooldown would be a product decision, not a defect.
- **Store credit spent beyond its balance:** refused under a lock (`INSUFFICIENT_STORE_CREDIT`).

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | DB change |
|---|---|---|---|
| 1 | CL-01 | `idempotent:optional` on `POST /loyalty/customers/{id}/adjust`. The adjust hook sends a key per payload. Feature test (replay, adjusted once). Hook test. | None |
| 2 | CL-02 | Refuse a manual deduction larger than the balance (422 `INSUFFICIENT_POINTS`), under the lock. Test. | None |
| 3 | CL-03 | Archive dialog shows the due and store credit when not zero. Test. | None |
| 4 | CL-04 | Customer and gift card list filters in the URL (`useUrlFilters`). Tests. | None |

Recommended: all four rows. Rows 1 and 2 protect point balances. Rows 3 and 4 are UI only.

## 6. Baseline test results (executed 2026-12-21, before any change)

| Check | Result | Log |
|---|---|---|
| Backend Customers, Loyalty and StoredValue tests (`pos_test`) | 53 passed (1710 assertions) | `.claude/reports/audit-customers-phpunit.log` |
| Vitest customers, loyalty and gift-cards | 45 passed (11 files) | `.claude/reports/audit-customers-vitest.log` |
| Probe (outside the repository) | CL-01 reproduced (40 → 80); CL-02 reproduced (−420); archived customer's due still collectable (201) | `.claude/reports/audit-customers-probe.log` |

Not run: Playwright (off by default). Not tried in a real browser.

## 7. Open items needing a decision

1. Row 1: key optional (recommended; matches audits 3a–5) or required?
2. Row 2: refuse the over-deduction (recommended), or allow it with a confirmation step in the UI? Refusing is simpler, and a manager who really means to claw back spent points still has returns for that.

## 8. Implementation results (rows 1–4, 2026-12-21)

You approved rows 1–4 with the recommended options: the key is optional, and an over-deduction is refused. No database change.

| Finding | As built | Main files |
|---|---|---|
| CL-01 (server) | `idempotent:optional` on `POST /loyalty/customers/{id}/adjust`. | `Loyalty/Presentation/Routes/api.php` |
| CL-01 (UI) | `useAdjustPointsMutation` keys by `keyFor(variables)` with the shared `useIdempotencyKey()`. It keeps the key after a retryable error and renews it after success or a refusal. | `frontend/src/features/loyalty/api.ts` |
| CL-02 | `PointsLedger::post` refuses an `adjustment` with negative points when the locked balance would drop below zero. It reuses the existing `INSUFFICIENT_POINTS` code and its details (`available`, `required`), so the en/bn messages already fit. Only the manual adjustment posts type `adjustment`, so returns, expiry and redemptions are unchanged. | `Loyalty/Application/Services/PointsLedger.php` |
| CL-03 | The archive dialog adds "They still owe {amount}. It can still be collected after archiving." and "They hold {amount} in store credit." when either is not zero. It uses the balance already loaded for the row. New en/bn keys `customers.archiveDue` and `customers.archiveStoreCredit`. | `customers/pages/customers-page.tsx`, `i18n/{en,bn}/customers.ts` |
| CL-04 | `useUrlFilters` on the customers list (search, group, archived, page) and the gift cards list (search, status, kind, page). | `customers-page.tsx`, `gift-cards-page.tsx` |

Checks executed after the change:

| Check | Result | Log |
|---|---|---|
| New `LoyaltyAuditFixesTest` (`pos_test`): same key → booked once, replayed; no key still works; −500 on 80 → 422 with no row; exactly the balance is fine; any deduction at 0 refused; additions always fine | 2 passed (22 assertions) | `.claude/reports/fix-cl-phpunit.log` |
| New `customers-loyalty-audit.test.tsx`: adjust key reuse; archive dialog shows due and store credit, and nothing extra at zero; customers URL drives the query and the archived switch updates the URL; gift cards URL drives the query | 5 passed | `fix-cl-vitest-new.log` |
| Pint (Loyalty) | passed | `fix-cl-pint.log` |
| Frontend `tsc`, lint | 0 / 0 | `fix-cl-tsc.log`, `fix-cl-lint.log` |
| Regression: Customers, Loyalty, StoredValue, Sales, Orders and Shared tests (`pos_test`) | 500 tests: 497 passed, 1 skipped, 2 failed, none caused by this change (below) | `fix-cl-regression.log` |
| Full vitest (includes the en/bn key parity and error-code snapshot tests) | 4392 passed, 3 skipped (559 files) | `fix-cl-vitest-full.log` |
| `npm run build` | exit 0 | `fix-cl-build.log` |

The two failures, neither in a file this change touches:

- `RouteGuardsTest`: the same 3 unrelated routes as in audits 3a–5, from other work in progress.
- `CheckoutAddressFieldsTest::test_thanas_of_a_district_in_either_language` (storefront TH1): "Failed asserting that an array contains 'Savar'". Run alone it passed (`fix-cl-thanas-rerun.log`). The route sends a public cache header, and the failure in the combined run points to state left by an earlier test. It is flaky and needs its own look; that is outside this module.

Not run: Playwright (off by default). Not tried in a real browser.
