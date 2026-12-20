<?php

use App\Modules\Shared\Infrastructure\Persistence\IdempotencyKey;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Stored idempotent responses are only needed while clients may still retry.
Schedule::command('model:prune', ['--model' => [IdempotencyKey::class]])->daily();

// Storefront popularity ("best sellers", popularity sort) from completed sales.
Schedule::command('storefront:refresh-product-stats')->hourly()->withoutOverlapping();

// P1b: "frequently bought together" from 180 days of web orders and POS sales, nightly from 03:00
// in each organization's timezone (hourly runs; once per organization and local day).
Schedule::command('pos:affinities:compute --nightly')->hourly()->withoutOverlapping();

// P2a: campaign visitor hashes only count a day's unique visitors; deleted after two days.
Schedule::command('marketing:prune-visitor-hashes')->daily();

// B15: store builder page insights are kept 90 days; their visitor hashes two days.
Schedule::command('marketing:prune-page-insights')->daily();

// Guest carts expire 30 days after their last change.
Schedule::command('cart:prune')->daily();

// BD2b: abandoned-cart reminders to signed-in shoppers (hourly; each cart reminded at most once).
Schedule::command('cart:reminders')->hourly()->withoutOverlapping();

// AI2a: AI drafts of online store texts are kept 30 days.
Schedule::command('online-catalog:prune-ai-drafts')->daily();

// AI2b: online store assistant conversations are kept 30 days after their last message.
Schedule::command('storefront:prune-assistant')->daily();

// SC1: daily "items need reordering" inbox alert per store, from 07:00 in each organization's
// timezone (hourly runs; one notification per store and local day).
Schedule::command('purchasing:reorder-notifications')->hourly()->withoutOverlapping();

// SC2: daily "quotes overdue" reminder per RFQ past its reply-by date, from 07:00 local time
// (hourly runs; one notification per RFQ and local day).
Schedule::command('purchasing:rfq-reminders')->hourly()->withoutOverlapping();

// R1: the owners' daily summary (in-app + e-mail) from `alerts.daily_summary_hour` local time;
// batch-expiry alerts per store from 08:00 local; reminders about register sessions open longer
// than `alerts.register_open_hours`; due (বাকি) reminder SMS on the weekly / monthly day from 10:00
// local. Hourly runs; each claimed once per subject and local day (alert_runs).
Schedule::command('reports:daily-summary')->hourly()->withoutOverlapping();
Schedule::command('inventory:expiry-alerts')->hourly()->withoutOverlapping();
Schedule::command('payments:open-register-reminders')->hourly()->withoutOverlapping();
Schedule::command('customers:due-reminders')->hourly()->withoutOverlapping();
// LOY2: expired loyalty points written off (any hour) and birthday points from 09:00 local; once per organization and local day.
Schedule::command('loyalty:daily')->hourly()->withoutOverlapping();
// LAY1: layaway due reminders (hourly; from 10:00 in each organization's timezone, once per local day).
Schedule::command('layaways:reminders')->hourly()->withoutOverlapping();
// SC4a: "Supplier bills due" (overdue and due within `alerts.supplier_bills_days_ahead` days) to
// users who pay suppliers, from 08:00 local; once per organization and local day (alert_runs).
Schedule::command('purchasing:supplier-bills-due')->hourly()->withoutOverlapping();
// SC5: "Overdue purchase orders" (a day or more late, and follow-ups due) to users who manage
// purchases, from 08:00 local; once per organization and local day (alert_runs).
Schedule::command('purchasing:overdue-orders')->hourly()->withoutOverlapping();
// SC6: "Write-offs waiting for approval" (over 24 h) to approvers, from 08:00 local; once per
// organization and local day (alert_runs).
Schedule::command('inventory:pending-write-offs')->hourly()->withoutOverlapping();

// Phase 8: yesterday's business insights per organization and branch, from 07:30 in each
// organization's timezone (runs every 30 minutes; one cached insight per scope and day).
Schedule::command('ai:daily-insights')->everyThirtyMinutes()->withoutOverlapping();

// P2b: scheduled Facebook / Instagram posts go out when due (each target once); interrupted ones are recovered.
Schedule::command('social:publish-due')->everyMinute()->withoutOverlapping();

// B11: store builder pages and themes scheduled to "publish later" go live when due (each schedule once).
Schedule::command('storefront:publish-scheduled')->everyMinute()->withoutOverlapping();

// Unpaid bank-transfer web orders are cancelled (and restocked) when their payment hold runs out.
Schedule::command('orders:expire-pending')->everyMinute()->withoutOverlapping();
// SHIP1: courier statuses of parcels booked through a courier API (backup for its webhook).
Schedule::command('orders:courier-sync')->everyThirtyMinutes()->withoutOverlapping();

// ACC1: safety net for automatic journals — posts documents (on or after posted_from) that have none yet.
Schedule::command('accounting:post')->hourly()->withoutOverlapping();

// G1b: heartbeats for System status (the scheduler itself, and a queued job for the queue worker).
Schedule::command('pos:heartbeat')->everyMinute();

// G1b: data retention (config pos.retention).
Schedule::command('pos:prune-records')->daily()->withoutOverlapping();

// G1b: nightly database backup at POS_BACKUP_TIME (application timezone) and its restore check
// 90 minutes later — only when POS_BACKUP_ENABLED.
if (config('pos.backup.enabled')) {
    $backupAt = preg_match('/^([01]?\d|2[0-3]):[0-5]\d$/', (string) config('pos.backup.time')) ? (string) config('pos.backup.time') : '02:00';
    Schedule::command('pos:backup')->dailyAt($backupAt)->withoutOverlapping()->onOneServer()->runInBackground();
    Schedule::command('pos:backup:verify')->dailyAt(Carbon::createFromFormat('H:i', $backupAt)->addMinutes(90)->format('H:i'))
        ->withoutOverlapping()->onOneServer()->runInBackground();
}
