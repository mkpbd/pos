# What the POS still needs: full report

**Date:** 2 January 2027. **Version checked:** branch `phase-8-ai`, commit `a0ad691e`.

This report says where something is missing, what goes wrong in the shop because of it, and which feature fixes it. It follows [FEATURE_GAP_AUDIT.md](FEATURE_GAP_AUDIT.md) of November 2026, most of which is built by now.

**Progress, 2 January 2027:** the safety group is built (A1, A2, F1, G1, G2, G3; tag OPS1 in the changelog). Those rows are marked *Built* below and say what is left for you.

## 1. Summary

The product is broad and already covers daily work: till, stock, buying, online store, courier booking, accounts, VAT forms, payroll and reports. What is missing falls into three groups.

1. **Three things to fix before you rely on it**: known security holes in installed packages, backups that are off and leave out pictures, and courier parcels that are only partly delivered or refused.
2. **Daily-work features that cost you time or money every week**: new-order alerts, unfinished orders, the call list, parcel stickers, collecting dues at the till, and correcting a wrong payment.
3. **Things that wait for you**: merchant accounts for online payment, couriers, Facebook and SMS, and a trial with your own printer.

**Priority:** P0 = fix before real use, or money or data is at risk. P1 = needed in daily business. P2 = useful later.
**Size:** S = small, M = medium, L = large.

### Do these today (no programming)

- Check that your live server has **no demo logins with the password `password`** (`admin@pos.test`, `owner@demo.test`, `manager@demo.test`, `cashier@demo.test`).
- Switch on the backup on the server (`POS_BACKUP_ENABLED=true`) and check *System status* the next day. After the next update it is on by default, unless the server's `.env` says `false`.
- For profit, use **Reports → Finance → Profit and loss (ledger)**, not the plain *Profit and loss*, until the server has the update with F1. It is complete only if automatic posting is on in Accounting.

## 2. Fix first (P0)

| # | Where | What is wrong | What is needed | Size |
|---|---|---|---|---|
| A1 | Server packages | 16 backend packages have 81 published security notices, 12 rated high. One lets a crafted upload point at other files on the server. Frontend packages are clean. | **Built.** Packages updated, all tests passed, a weekly check added. The check also found one in the PDF program (`ws`), now updated too. Left: update the server. | S |
| A2 | Backups | Backups are off by default and save only the database. If the disk fails, product photos, banners and uploaded files are lost. | **Built.** The nightly backup is on by default and copies the uploaded files. Left for you: a place outside the server, an alert e-mail address, and one practice restore. | M |
| A3 | Courier parcels | If a customer keeps one item of two, or refuses the parcel but pays the delivery charge, the real amount cannot be entered. The order stays on *Shipped* and no list shows it. | A *Partly delivered* step: items kept, money really collected, items coming back. A *Parcels coming back* list with an alert. On arrival choose *back to stock* or *damaged*. | M |

## 3. Online store and orders

| # | Pri | What is missing today | Feature needed | Size |
|---|---|---|---|---|
| B1 | P1 | A new order or chat shows only inside the open admin. If nobody looks, the customer waits. | Sound and browser message; optional SMS or e-mail to chosen staff. Phone push later (G5). | S |
| B2 | P1 | A guest who types name and phone and then stops is lost. | *Unfinished orders* list with call, WhatsApp and *make it an order*; removed automatically when the person orders. | M |
| B3 | P1 | No work list for confirmation calls: two people may call the same customer, others are forgotten. Orders nobody can reach keep stock reserved. | Assign orders to staff; results such as *no answer* and *call later*; a *call now* list; automatic cancel after some days; duplicate-order warning. | M |
| B4 | P1 | No parcel stickers and no scanning. A tracking number cannot be added or corrected after shipping. | Sticker printing (one or many), scan when packing and handing over, edit the tracking number, search by it. | M |
| B5 | P1 | Only your own history of a phone number is checked. A buyer who refused parcels from other shops looks new. | Look the number up at the courier, show the result on the order, use it in the existing *hold risky orders* rule. *Waits for courier accounts.* | M |
| B6 | P1 | Steadfast and Pathao were tested only against imitation replies. Every Pathao parcel is booked as 0.5 kg. | Trial with real accounts, real weight sent to Pathao, a warning when status checks fail; then RedX or Paperfly. *Waits for courier accounts.* | M |
| B7 | P1 | No automatic card, bKash or Nagad payment. Staff check each transaction ID by hand. | SSLCommerz, bKash or Nagad: payment page, automatic confirmation, refund. Start with one. *Waits for a merchant account.* | L |
| B8 | P1 | No report shows which courier, district or product brings returns, or whether a boosted post made a profit. | Delivery report by courier, district, product, staff and source. Advert cost per campaign, then profit per order and per campaign. | M |
| B9 | P1 | No *Buy 1 Get 1*, *any 3 for 999* or combo price, at the till or online. | One offer engine for both, with correct returns and a clear line on the receipt. | L |
| B10 | P1 | Wholesale and quantity prices work only at the till. Resellers on the website or by phone order get the retail price. | The same prices in staff-entered orders and for signed-in wholesale customers; *buy 10+ at …* on the product page. | M |
| B11 | P1 | The store's first visit on a phone downloads about 465 KB of code. It was about 250 KB earlier. | Load only what the page needs, and check the size before each release. | M |
| B12 | P1 | Messenger, Instagram and comments are outside the system, so staff retype every order. | Bring them into the existing live chat, with *send product* and *make order*. *Waits for a Meta app.* | L |
| B13 | P2 | No size exchange, pre-order, photo review, guest review, or paying with gift card or store credit online. | Build in this order: exchange, review link by SMS, pre-order with advance, store credit. | L |

## 4. Till, customers and dues (baki)

| # | Pri | What is missing today | Feature needed | Size |
|---|---|---|---|---|
| C1 | P1 | A wrong due payment (5,000 instead of 500, or the wrong customer) cannot be undone. A lost due cannot be written off. | *Void payment* with reason and permission; *write off due* with approval. Both correct the accounts. | M |
| C2 | P1 | Dues cannot be collected at the till, the customer gets no money receipt, and the memo does not show the previous due. | *Receive due* button, printed and SMS receipt, *Previous due* and *Total due* on the memo. | M |
| C3 | P1 | The sales list shows one day at a time and finds a sale only by invoice number. | Date range, and search by phone, name, product or serial number. | S |
| C4 | P1 | If the cashier pressed *Cash* but the customer paid by bKash, the whole sale must be cancelled and rung again. | *Correct payment* and *Add customer* on a finished sale, with a manager's PIN. | M |
| C5 | P1 | Credit sales have no pay-by date. A cashier cannot give credit with a manager's PIN. | Pay-by date, *Overdue* list, reminders by date, PIN approval for credit. | M |
| C6 | P2 | No quotation for offices, no delivery challan from a till sale, no instalment (kisti) plan. | Quotation turned into a sale; challan without prices; instalments after C5. | L |
| C7 | P2 | Very old sales can be returned without a warning. The link in a due reminder does not show the due. | Return limit in days; private statement link for the customer. | M |

## 5. Products, stock and buying

| # | Pri | What is missing today | Feature needed | Size |
|---|---|---|---|---|
| D1 | P1 | When the buying cost goes up, nobody is told to raise the selling price, and the till does not warn below cost. | After receiving: old cost, new cost, profit % and suggested price, updated in one click. Below-cost warning. | M |
| D2 | P1 | A wrong cost on a posted bill, or a later company discount, cannot be corrected without returning the goods. A cheque dated next month counts as paid today. | Supplier price correction and rebate note; cheque register (given, cleared, bounced) with a reminder. | M |
| D3 | P1 | Product import has no pictures, weight, serial tracking, carton price or branch price. Each product must be opened by hand. | Add these columns, and upload pictures in bulk matched by SKU. | M |
| D4 | P2 | Combos must be packed in the system first; they cannot take the parts from stock when sold. | Combo product that takes its parts at the moment of sale. *Needs your decision: left out on purpose earlier.* | L |
| D5 | P2 | If two people save the same price table, the last one wins silently. | *Someone changed this, reload* warning; unique category names. *Needs your yes: small database change.* | M |
| D6 | P2 | Supplier bills cannot be kept as photos, and orders go to suppliers only by e-mail. | Photo or PDF on receipts and payments; *Send on WhatsApp*. | M |

## 6. Accounts, VAT, staff and reports

| # | Pri | What is missing today | Feature needed | Size |
|---|---|---|---|---|
| F1 | P1 | **Error:** the plain *Profit and loss* report leaves out salaries paid through Payroll and stock losses, so profit looks too high. | **Built.** Salaries, lost stock and till differences are in the report, with a warning when salaries were also entered as an expense. | S |
| F2 | P1 | VAT always subtracts purchase VAT. That may be wrong if you sell at a reduced rate. VAT on expenses and the return credit note (Mushak-6.7) are missing. | A VAT accountant confirms your rate and forms first. Then build what applies. | M |
| F3 | P1 | VAT deposits, staff tax, owner's money and loans need a debit and credit entry by hand. | A simple *Other money in / out* form with these choices, and what is still owed. | M |
| F4 | P1 | Old customer and supplier dues are not carried into the accounts, and opening stock can be counted twice. | A start-up helper, and a monthly check of accounts against dues and stock. | M |
| F5 | P1 | Staff who take Messenger or phone orders earn no commission. Nothing warns about an unpaid advance when someone leaves. | Commission on delivered web orders; final settlement sheet; daily-wage pay. | M |
| F6 | P2 | Expenses have no bill photo, monthly repeat, unpaid bills or approval. | Add all four, starting with photo and monthly repeat. | M |
| F7 | P2 | Only one fixed daily summary is sent, by e-mail and in the app. | Profit, dues and courier-held cash in it; a short SMS; chosen reports weekly or monthly. | M |
| F8 | P2 | Bank and bKash statements are ticked line by line. | Upload the statement and match automatically. | M |
| F9 | P2 | No asset list, budgets or sales targets. | Assets with monthly depreciation, budget per expense type, target per branch and salesperson. | L |
| F10 | P2 | The AI features were never tried with a real account. | Trial with about 20 real questions, a monthly limit, staff first. *Waits for an AI key.* | S |

## 7. Running the system

| # | Pri | What is missing today | Feature needed | Size |
|---|---|---|---|---|
| G1 | P1 | `git pull` needs many manual steps. A skipped step has already broken pages, and nothing warns you. | **Built.** `deploy/scripts/update.sh`, and warnings about a half-done update. Version numbers are not done: a git server has no quick way back. | M |
| G2 | P1 | About 30 timed jobs (reminders, courier status, backup, best sellers) stop silently if the scheduler stops. On this PC the sales figures were last refreshed in November. | **Built.** A notice in the admin, an e-mail when the worker stops, and an address for an outside monitor. Left for you: set up that monitor. | S |
| G3 | P1 | A clean server has no way to create the first platform administrator without a programmer. | **Built.** `php artisan pos:install`, a demo account warning, and a go-live list in the deployment guide. | M |
| G4 | P1 | Printer, drawer, scanner, SMS and couriers were never tried with your own devices and accounts. | One trial day: sale with receipt, web order with SMS, parcel, return, stock count, label printing. *Waits for you.* | M |
| G5 | P2 | The admin cannot be installed on a phone, and the camera cannot scan barcodes. | Installable admin with push alerts and camera scanning. | M |
| G6 | P2 | The Bangla manual does not cover live chat, courier booking, customer merge or product groups. Order e-mails to shoppers are always in English. | New manual sections (when you ask for them); e-mails in the shopper's language. | M |
| G7 | P2 | Access keys for other software have full rights. Two-step sign-in is not forced for the top administrator. | Keys with limited rights, and forced two-step sign-in. | M |
| G8 | P2 | Above about 5,000 live products the shop page is slow after each change. | Filtering inside the database, and a daily sales summary table. | L |

## 8. Only if it fits your business

| If you sell or want | You also need | Size |
|---|---|---|
| Phones, electronics, appliances | Serial number (IMEI) on web orders and in stock counts: today a phone sold online still shows as in stock. Then warranty months and a repair book. **P1 for you in that case.** | M, then L |
| Groceries or medicine | Printed maximum price (MRP), price per batch, and barcodes from a weighing scale | M |
| A supershop counter | A second screen for the customer with total and bKash QR code | M |
| To sell this software to other shops | Plans, limits, billing, data export and deletion, protected sign-up | L |

Not planned, by your earlier decisions: restaurant mode and selling without internet.

## 9. What I need from you

| From you | It unlocks |
|---|---|
| Steadfast and Pathao merchant keys | B5, B6 |
| SSLCommerz, bKash or Nagad merchant or sandbox account; say which comes first | B7 |
| Meta (Facebook) app with business verification, and page access | B12 |
| SMS gateway account, and your printer, drawer and scanner models | G4 |
| A place for backup copies (Google Drive, S3 or a second server) and an alert e-mail address | A2 |
| A VAT accountant's answer on your rate and forms | F2 |
| AI key and a monthly limit | F10 |
| What you mainly sell (clothes, electronics, grocery …) | Section 8 |

## 10. Suggested order

1. **Safety:** A1, A2, G1, G2, F1, G3
2. **Parcels and orders:** A3, B1, B4, B3, B2
3. **Dues at the counter:** C1, C2, C3, C4, C5
4. **Prices and offers:** D1, B10, B9, D3
5. **Figures and accounts:** B8, F4, F3, F5, D2, B11
6. **P2 items**, chosen by what your shop needs

B5, B6, B7, B12, F2 and G4 start as soon as you have the accounts or answers in section 9.

Three small faults found on the way, each quick to fix:

- Hand-picked product rows on the homepage show only the first 8 products by default, without telling you.
- One automatic test fails every year around 1 January. The feature it tests is fine.
- The Bangla manual (section 24.5) says tax and provident fund deposits can be entered as an expense. That makes profit too low.

## 11. How this was checked, and what was not

Six separate reviews read the code and compared it with similar products. Three more then tried to prove each finding wrong. Overlapping findings were merged, and A1, A3, F1, the backup settings and the missing void in C1 were checked once more by hand.

**Not checked:**

- Your live server: its version, backups, e-mail, timed jobs and demo accounts.
- Real couriers, SMS, printers, Facebook or AI.
- How many orders at the same moment the checkout can take.
- Your real sales figures, so how often each problem happens in your shop is unknown.
- Bangladesh VAT law at its source. F2 rests on a published tax summary.

## 12. Evidence for developers

| # | Where to look |
|---|---|
| A1 | `composer audit` on 2 Jan 2027; `backend/composer.json` pins `openspout/openspout` 5.12.2. The resolved update moves `symfony/*` from 7.4 to 8.2, so run the full suite |
| A2 | `backend/config/pos.php` (`backup.enabled` false), `System/Application/Actions/PerformBackup.php` (`pg_dump` only) |
| A3 | `Shipping/Domain/CourierParcelStatus.php` (`partial_delivered`, `partial_delivery` have no outcome), `Orders/Application/Actions/RecordCodRemittance.php` `collected()`, `OrderWorkflow::recordCodPaymentLocked()`, `Orders/Application/Services/ReturnPolicy.php` |
| B1 | `Orders/Infrastructure/Notifications/NewOnlineOrderNotification.php` (database only), `frontend/src/features/notifications/notification-bell.tsx` |
| B2 | `frontend/src/storefront/checkout/draft.ts`, `Cart/Application/Services/CartReminders.php:66` |
| B3 | `Orders/Infrastructure/Console/ExpirePendingOrdersCommand.php:34`, `Orders/Application/Services/OrderEditability.php:31` |
| B4 | `Orders/Presentation/Http/Controllers/WebOrderController.php:124,186,589` |
| B5, B6 | `Orders/Application/Queries/PhoneDeliveryReport.php`, `Shipping/Infrastructure/Couriers/PathaoClient.php:31,61` |
| B7 | `OnlinePayments/Domain/GatewayCode.php` |
| B8 | `Marketing/Application/Queries/CampaignStats.php`, `Reports/Application/Support/SalesFacts.php` |
| B9 | `Promotions/Domain/PromotionType.php` |
| B10 | `Sales/Application/Services/CartPricer.php:87`, `Orders/Application/Actions/PlaceStaffOrder.php` |
| B11 | `frontend/src/storefront/routes.tsx:4-10` |
| B12 | `Social` and `LiveChat` modules: no message or comment intake |
| C1 | `Sales/Application/Actions/ReceiveCustomerPayment.php:25`, `Sales/Presentation/Routes/api.php:47-48` |
| C2 | `frontend/src/features/pos/components/stored-value-menu.tsx`, `frontend/src/features/sales/components/receipt.tsx:157` |
| C3 | `frontend/src/features/sales/pages/sales-pages.tsx:101`, `SaleController::index` |
| C4 | `Sales/Presentation/Routes/api.php:17`, `CancelSale.php` |
| C5 | `Sales/Application/Actions/CompleteSale.php:141`, `SendDueRemindersCommand.php` |
| D1 | `Purchasing/Application/Actions/PostGoodsReceipt.php` `recordCatalogCosts` |
| D2 | `Purchasing/Application/Queries/SupplierAccount.php`, `Accounting/Domain/SystemAccount.php:230` |
| D3 | `Products/Application/Imports/ProductsImport.php:61-77` |
| D5 | `Products/Application/Actions/SaveVariantGrid.php`, `docs/audit/modules/product-catalog-audit.md` (PC-01, PC-04) |
| F1 | `Reports/Application/Reports/ProfitAndLossReport.php` `entries()` reads only `expenses` |
| F2 | `Reports/Application/Reports/VatSummaryReport.php:72`, `Accounting/Application/Posting/Rules/ExpenseRule.php:15` |
| F3 | `Accounting/Application/Actions/TransferMoney.php:55` |
| F4 | `Accounting/Application/Actions/SetOpeningBalances.php`, `StockAdjustmentRule.php` |
| F5 | `Sales/Infrastructure/EloquentStaffSales.php`, `Hr/…/LeaveCompany.php` |
| G1 | `deploy/scripts/release.sh`, `System/Application/Services/SystemStatus.php:34-47` |
| G2 | `System/Presentation/…/HealthController.php:29`, callers of `OpsAlerts` |
| G3 | `backend/database/seeders/DatabaseSeeder.php:33,44` |
| G5 | `Shared/Infrastructure/Http/Middleware/SecurityHeaders.php:38`, `deploy/nginx/snippets/pos-admin-headers.conf:14` |
| G8 | `docs/PERFORMANCE.md` sections 5, 6 and 10 |
| Serial numbers | `Orders/Application/Actions/PlaceOrder.php:258`, `Inventory/Application/Actions/PostStockAdjustment.php:116` |
