# Module audit 14: Content & Media

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `db57dec7`)
- **Status:** audited; rows 1–2 approved and implemented (section 8), not committed.
- **Method:** I read the code, then ran a throw-away probe test on `pos_test` (not committed; output in `.claude/reports/audit-content-probe.log`). I did not test in a real browser because Playwright is off unless requested.

## 1. Scope

| Layer | Files |
|---|---|
| Routes | `cms/*` (pages, FAQ, blog categories and posts, contact messages, newsletter subscribers and export, AI texts), `newsletter/*` (subscriber summary, campaigns, test, send), `media/*` (list, upload, details, delete, usage, edit); public `store/pages/{slug}`, `store/faq`, `store/blog*`, `store/contact`, `store/newsletter*` (subscribe, confirm, unsubscribe, signed unsubscribe) |
| Backend read | `Cms`: `SavePage`, `SaveBlogPost`, `ManageFaq`, `NewsletterSubscriptions`, `NewsletterCampaigns`, `SendNewsletterCampaignJob`, `NewsletterCampaignMail`, `NewsletterSubscriberController` (export), `StoreContentController`, `StoreBlogController`, migrations (slug and token indexes, campaign status check). `Media`: `MediaController`, `UploadMedia`, `DeleteMedia`. `Storefront/Presentation/Http/Middleware/StorefrontHttpCache.php` (public caching and previews) |
| Frontend read | `features/content/pages/*` (pages, blog, FAQ, messages, newsletter subscribers, form submissions), `features/content/api.ts`, `features/media/pages/media-library-page.tsx` |

Form submissions are served by the Storefront module (module 12); only their admin page is looked at here. Newsletter campaign pages live under Marketing (module 13, MK-02).

## 2. What is already in good shape

- **Permissions.** Content routes need `cms.manage`, media `media.read` / `media.manage`.
- **Uploads.** Only raster images are accepted (`jpeg, png, webp, gif, avif`; no SVG), at most 5 MB and 6000 × 6000 px. Files get a random name under the organization's folder, and are re-encoded without metadata where possible. Picture edits are limited to 30 a minute per user.
- **Deleting media.** A picture still in use is refused (`IN_USE`), with a foreign-key check as the last guard. Deletes are audited.
- **Stored HTML.** Page and blog bodies are sanitized on every save, translations included (ADR-009). HTML-mode pages and page CSS need `storefront.custom_html` / `storefront.custom_css`.
- **Slugs** are unique per organization, ignoring case, in the database (pages, blog posts, blog categories).
- **Public pages** show published content only. A staff preview (`?preview`) is answered `no-store, private`, so no shared cache keeps a draft.
- **Newsletter sign-up** is double opt-in. Confirm and unsubscribe tokens are random, travel only in the e-mail, and are stored as SHA-256 hashes with unique indexes. Campaign e-mails carry a signed unsubscribe link. Pending and unsubscribed addresses never get a campaign. Sending is one attempt only, so a retry cannot e-mail anyone twice.
- **Export.** The subscriber CSV uses the shared formula-injection guard and is audited.
- **FAQ reorder** must list every entry once, under a row lock.
- **Contact form and newsletter sign-up** are throttled.

## 3. Findings

### CM-01: Low (reliability). A newsletter campaign whose send fails stays "Sending" for ever

*Send* marks the campaign `sending` and queues one job that queues a mail per subscriber, chunk by chunk. The job runs once (`tries = 1`, on purpose: a retry would e-mail the first chunks twice) and has no failure handler. If it fails (queue or database outage, worker killed after the 900 s timeout), the campaign stays `sending`. The admin page then polls it every 3 seconds, and the campaign can no longer be sent, edited or deleted.

**Evidence** (probe; the job made to fail after *Send*):

```
send => 202 status=sending
job failed: ...
after failure status=sending sent_count=0
resend => CAMPAIGN_NOT_DRAFT
edit => CAMPAIGN_NOT_DRAFT
delete => CAMPAIGN_NOT_DRAFT
```

The only way out is a manual database update. Because each mail is queued separately, the loop itself is short, so this needs an outage at the wrong moment. It is rare, but nothing tells staff what happened.

- **Fix (recommended, needs a schema change):**
  - A new `failed` status, plus `last_subscriber_id` on `newsletter_campaigns`. Delivery records the last subscriber it queued.
  - The job's failure handler marks the campaign `failed`.
  - The campaign page shows "Sending stopped after N of M" with a *Resume* button. *Resume* continues after `last_subscriber_id` (subscribers in id order), so nobody gets the campaign twice; at most the one mail being queued when it failed is repeated.
  - Migration: one nullable column, and the status check constraint extended with `failed`. Existing rows are untouched.
- **Alternative (no schema change):** the failure handler marks the campaign `sent` with the partial `sent_count`. This unblocks the page but reports a half-sent campaign as sent, and the rest of the list never gets it. Not recommended.
- **Files:** `Cms/Application/Actions/NewsletterCampaigns.php`, `Infrastructure/Jobs/SendNewsletterCampaignJob.php`, `Domain/CampaignStatus.php`, `NewsletterCampaignController.php` (resume route), a migration, tests, API docs; `features/content/api.ts`, `features/marketing/pages/newsletter-pages.tsx`.

### CM-02: Low (UX). Content page and blog post lists forget their filters

| List | What is lost |
|---|---|
| Pages | Search, status and page are kept only in the component. Opening a page and pressing *All pages*, or reloading, resets them. |
| Blog posts | Tab (all / drafts / scheduled / published), category, search and page, the same way. |

Other modules use the shared hooks for this (`useUrlFilters`, `useListState`, `useBackTo`; HR-02, WS-02, MK-02). Messages, subscribers and the media library open nothing in a separate page (their actions are inline or in dialogs), so only a reload resets them. They are left as they are.

- **Fix:** keep those filters in the URL with `useUrlFilters`. The rows and *New* links pass `useListState()`, and the editors' back links and the page shown after a delete use `useBackTo(...)`. Frontend only.
- **Files:** `features/content/pages/pages-page.tsx`, `page-editor-page.tsx`, `blog-posts-page.tsx`, `blog-post-editor-page.tsx`; a new test file.

## 4. Not issues (checked and ruled out)

- **Stored XSS through pages, blog posts or picture names:** bodies are sanitized; picture names are only shown as text.
- **SVG or disguised uploads:** refused by the image and type rules; each file's header is read for its size, and most formats are re-encoded.
- **Unsubscribing someone else:** needs the token from their e-mail or the signed link.
- **Draft content leaking through the HTTP cache:** previews are `no-store`.
- **Branch scoping:** pages, blog, FAQ, subscribers and media belong to the organization's online store, not to a branch.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | DB change |
|---|---|---|---|
| 1 | CM-01 | A failed send marks the campaign `failed`; *Resume* continues after the last subscriber reached. Tests. | **Yes**: `newsletter_campaigns.last_subscriber_id` (nullable) and `failed` added to the status check |
| 2 | CM-02 | Pages and blog post lists keep their filters in the URL; the editors' back links return to them. Tests. | None |

## 6. Baseline test results (executed 2026-12-22, before any change)

| Check | Result | Log |
|---|---|---|
| Backend Cms + Media (`pos_test`) | 52 passed (967 assertions) | `.claude/reports/audit-content-phpunit.log` |
| Vitest content, media | 70 passed (13 files) | `.claude/reports/audit-content-vitest.log` |
| Probe (throw-away, not committed) | 1 passed; output above | `.claude/reports/audit-content-probe.log` |

Not run: Playwright (off by default). Not tried in a real browser.

## 7. Open items needing a decision

1. CM-01: the recommended fix needs a migration (one nullable column, and a wider status check). Approve it, take the no-schema alternative, or leave CM-01 for later (it is rare)?

## 8. Implementation results (rows 1–2, 2026-12-22)

Open item 1 decided: the recommended fix, with the migration.

| Finding | As built | Main files |
|---|---|---|
| CM-01 | New status `failed` (`CampaignStatus::Failed`). The send job has `failOnTimeout = true` (still `tries = 1`, 900 s), and its `failed()` calls `NewsletterCampaigns::markFailed()`, which locks the row and turns a `sending` campaign into `failed`, audited `newsletter_campaign.failed` with `sent_count` and the reason. Subscribers are mailed in id order; after each mail is queued, `sent_count` and the new `last_subscriber_id` are saved, so a failure loses at most the mail being queued. New `POST /newsletter/campaigns/{id}/resume` (`cms.manage`, throttled like send): only a `failed` campaign (else 422 `CAMPAIGN_NOT_FAILED`); it sets `sending`, audits `newsletter_campaign.resumed` and queues the job after commit, which continues after `last_subscriber_id`. A failed campaign stays read-only (edit, delete and send still answer `CAMPAIGN_NOT_DRAFT`). On the campaign page, a stopped campaign shows *Stopped* (red), an alert with how many were sent, and *Resume sending*; the list shows *Stopped* with its count. English and Bangla texts. | `backend/app/Modules/Cms/Infrastructure/Database/Migrations/2027_01_25_100000_add_resume_to_newsletter_campaigns.php` (new), `Domain/CampaignStatus.php`, `Infrastructure/Models/NewsletterCampaign.php`, `Application/Actions/NewsletterCampaigns.php`, `Infrastructure/Jobs/SendNewsletterCampaignJob.php`, `Presentation/Http/Controllers/NewsletterCampaignController.php`, `Presentation/Routes/api.php`; `frontend/src/features/content/api.ts`, `features/marketing/pages/newsletter-pages.tsx`, `i18n/{en,bn}/marketing.ts`, `i18n/{en,bn}/errors.ts`, `i18n/backend-error-codes.txt` |
| CM-02 | The content pages list keeps `q`, `status` and `page` in the URL, the blog posts list `tab`, `category`, `q` and `page` (`useUrlFilters`; an unknown `tab` falls back to *All*). Their links (rows, *New*) pass `useListState()`; the editors' back link, the page opened after creating, and the page shown after deleting use `useBackTo(...)`. | `features/content/pages/pages-page.tsx`, `page-editor-page.tsx`, `blog-posts-page.tsx`, `blog-post-editor-page.tsx` |

**Migration `2027_01_25_100000`** (generated; run on `pos_test` by the tests; **run on the dev database `pos` on 2026-12-22** at the user's request, after the module was committed, by its path only, with `newsletter_campaigns` empty there). It adds the nullable `newsletter_campaigns.last_subscriber_id uuid` (no foreign key: a subscriber may be deleted later, and it is only a cursor) and, on PostgreSQL, replaces `newsletter_campaigns_status_check` with `status IN ('draft','sending','sent','failed')`. Both are quick on a small table and keep existing rows as they are. `down()` refuses to run while any campaign is `failed`, then restores the old check and drops the column. The rollback was not exercised separately.

**Campaigns already stuck before the upgrade.** The migration does not touch them (they stay *Sending*). To make one resumable, a reviewed manual script (not run; run inside a transaction on the right database after a backup):

```sql
-- 1. Precheck: campaigns still "sending" long after their send began.
SELECT id, organization_id, subject, recipients_count, sent_count, updated_at
FROM newsletter_campaigns
WHERE status = 'sending' AND updated_at < now() - interval '2 hours'
ORDER BY updated_at
LIMIT 50;

-- 2. Mark one stopped (repeat per id after checking it).
BEGIN;
UPDATE newsletter_campaigns
SET status = 'failed', updated_at = now()
WHERE id = '<campaign id>' AND status = 'sending'
RETURNING id, status, sent_count;
COMMIT;
```

Such a campaign has no `last_subscriber_id`, so *Resume* starts again from the first subscriber. Before the fix `sent_count` grew per finished chunk, so if it is above 0 those subscribers (and part of the next chunk) would get the mail twice: resume only campaigns with `sent_count = 0`, or accept the repeat.

| Check | Result | Log |
|---|---|---|
| New `NewsletterResumeTest` (3 tests). A send that fails at the 3rd of 5 subscribers (chunks of 2) leaves the campaign `failed` with 2 sent, audited; delete and send refuse it (`CAMPAIGN_NOT_DRAFT`; edit uses the same draft check, not asserted here); *Resume* mails only the other 3 (each subscriber exactly once) and ends `sent`, audited. Only a failed campaign can be resumed (`CAMPAIGN_NOT_FAILED` for a draft and a sending one); a cashier gets 403, another organization 404. The job keeps `tries = 1` and has `failOnTimeout` | 3 passed (44 assertions) | `.claude/reports/fix-cm-phpunit-new.log` |
| Pint (Cms) | passed after fixing the new test's style | `fix-cm-pint.log` |
| Backend Cms + Media + Storefront + Marketing (`pos_test`, after Pint) | 934 passed (61554 assertions) | `fix-cm-phpunit.log` |
| New `features/content/content-media-audit.test.tsx` (5 tests): stopped campaign shows the alert and *Resume sending*, which posts and shows *Sending*; the list shows *Stopped* with its count; pages list filters from the URL and the editor's back link returns to them; the same for blog posts; plain back link when the editor is opened by URL | 5 passed | `fix-cm-vitest-new.log` |
| Error-code snapshot (`backend-error-codes.txt`, every code has a message) | updated with `CAMPAIGN_NOT_FAILED`; passes | `fix-cm-codes.log` |
| Frontend typecheck, lint | 0 errors (lint: 1 warning, already there before, in `store-builder/inspector/content-forms.tsx`) | `fix-cm-tsc.log`, `fix-cm-lint.log` |
| Full vitest | 4427 passed, 3 skipped (567 files) | `fix-cm-vitest-full.log` |
| Build | ok | `fix-cm-build.log` |

Docs: CHANGELOG, `docs/API_DOCUMENTATION.md` (Newsletter), `docs/DATABASE_DESIGN.md` (`newsletter_campaigns`), `docs/DEPLOYMENT_GUIDE.md` (upgrade note). Not run: Playwright (off by default). Not tried in a real browser.
