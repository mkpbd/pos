<?php

use App\Modules\Shared\Application\Contracts\StorefrontContentVersion;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/**
 * SGP1: product groups on the shop page ("Popular products", "New arrivals", …). They are
 * sections like those of the homepage, kept apart by `placement`: `home` (every existing row)
 * or `shop`.
 *
 * Stores that are already set up get the two automatic groups; new ones get them when their
 * settings are first saved (SaveStorefrontSettings). Inserts only, and only for a store without
 * any shop group, so it is safe to run again.
 *
 *   ALTER TABLE homepage_sections ADD COLUMN placement varchar(20) NOT NULL DEFAULT 'home';
 *   ALTER TABLE homepage_sections ADD CONSTRAINT homepage_sections_placement_check CHECK (placement IN ('home', 'shop'));
 */
return new class extends Migration
{
    private const GROUPS = [
        ['best_sellers', 'Popular products', 'জনপ্রিয় পণ্য'],
        ['new_arrivals', 'New arrivals', 'নতুন পণ্য'],
    ];

    public function up(): void
    {
        Schema::table('homepage_sections', function (Blueprint $table) {
            $table->string('placement', 20)->default('home')->after('organization_id');
        });
        if (DB::getDriverName() === 'pgsql') {
            DB::statement("ALTER TABLE homepage_sections ADD CONSTRAINT homepage_sections_placement_check CHECK (placement IN ('home', 'shop'))");
        }

        $now = now();
        $stores = DB::table('storefront_settings as s')
            ->whereNotExists(fn ($q) => $q->from('homepage_sections as h')->whereColumn('h.organization_id', 's.organization_id')->where('h.placement', 'shop'))
            ->orderBy('s.organization_id')->pluck('s.organization_id')->all();
        foreach ($stores as $org) {
            foreach (self::GROUPS as $position => [$source, $title, $bangla]) {
                DB::table('homepage_sections')->insert([
                    'id' => (string) Str::uuid7(),
                    'organization_id' => $org,
                    'placement' => 'shop',
                    'type' => 'product_carousel',
                    'title' => $title,
                    'translations' => json_encode(['bn' => ['title' => $bangla]], JSON_UNESCAPED_UNICODE),
                    'config' => json_encode(['source' => $source, 'category_id' => null, 'limit' => 8, 'view_all_url' => null]),
                    'is_enabled' => true,
                    'sort_order' => $position,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
            // Query-builder inserts fire no model events: refresh the store's cached pages.
            app(StorefrontContentVersion::class)->bump((string) $org);
        }
    }

    /**
     * Shop groups cannot be told apart without the column. They are kept, switched off, so they
     * do not turn up on the homepage.
     */
    public function down(): void
    {
        DB::table('homepage_sections')->where('placement', 'shop')->update(['is_enabled' => false]);
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE homepage_sections DROP CONSTRAINT IF EXISTS homepage_sections_placement_check');
        }
        Schema::table('homepage_sections', function (Blueprint $table) {
            $table->dropColumn('placement');
        });
    }
};
