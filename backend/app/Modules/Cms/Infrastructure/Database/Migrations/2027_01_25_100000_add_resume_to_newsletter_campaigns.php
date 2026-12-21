<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Audit CM-01: a newsletter campaign whose sending job fails is marked `failed` (it stayed
 * `sending` for ever) and can be resumed after the last subscriber it reached.
 *
 * PostgreSQL:
 *   ALTER TABLE newsletter_campaigns ADD COLUMN last_subscriber_id uuid NULL;
 *   ALTER TABLE newsletter_campaigns DROP CONSTRAINT newsletter_campaigns_status_check;
 *   ALTER TABLE newsletter_campaigns ADD CONSTRAINT newsletter_campaigns_status_check
 *       CHECK (status IN ('draft', 'sending', 'sent', 'failed'));
 *
 * `last_subscriber_id` is a cursor, not a foreign key: subscribers are mailed in id order and a
 * resume continues after it. Existing rows keep NULL and their status. Rollback refuses while a
 * campaign is `failed`, so no row is left outside the old check.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('newsletter_campaigns', function (Blueprint $table) {
            $table->uuid('last_subscriber_id')->nullable();
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE newsletter_campaigns DROP CONSTRAINT IF EXISTS newsletter_campaigns_status_check');
            DB::statement("ALTER TABLE newsletter_campaigns ADD CONSTRAINT newsletter_campaigns_status_check CHECK (status IN ('draft', 'sending', 'sent', 'failed'))");
        }
    }

    public function down(): void
    {
        if (DB::table('newsletter_campaigns')->where('status', 'failed')->exists()) {
            throw new RuntimeException('Some newsletter campaigns are marked failed: resume or fix them before rolling back.');
        }

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE newsletter_campaigns DROP CONSTRAINT IF EXISTS newsletter_campaigns_status_check');
            DB::statement("ALTER TABLE newsletter_campaigns ADD CONSTRAINT newsletter_campaigns_status_check CHECK (status IN ('draft', 'sending', 'sent'))");
        }

        Schema::table('newsletter_campaigns', function (Blueprint $table) {
            $table->dropColumn('last_subscriber_id');
        });
    }
};
