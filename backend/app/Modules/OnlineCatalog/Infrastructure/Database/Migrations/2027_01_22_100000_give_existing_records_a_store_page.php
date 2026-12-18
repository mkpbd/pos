<?php

use App\Modules\Shared\Application\Contracts\StorefrontContentVersion;
use App\Modules\Shared\Domain\Slug;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * WEB1: every product and category is on the online store by default. New ones get their
 * listing when they are created (GiveNewRecordsAStorePage); this gives the existing ones that
 * were never set up for the web the same: a published listing for each product that is not
 * archived, a visible listing for each category. Rows that already have a listing are left
 * exactly as they are, so drafts, unpublished products and hidden categories stay hidden.
 * Data only (inserts); safe to run again — it only fills what is still missing.
 */
return new class extends Migration
{
    public function up(): void
    {
        $now = now();
        $changed = [];

        DB::transaction(function () use ($now, &$changed) {
            $missing = [
                // [listing table, key, record query, default flag, slug fallback]
                ['category_listings', 'category_id', DB::table('categories as r')
                    ->leftJoin('category_listings as l', 'l.category_id', '=', 'r.id')
                    ->whereNull('l.id'), ['is_visible' => true], 'category'],
                ['product_listings', 'product_id', DB::table('products as r')
                    ->leftJoin('product_listings as l', 'l.product_id', '=', 'r.id')
                    ->whereNull('l.id')->whereNull('r.deleted_at'), ['is_published' => true], 'product'],
            ];

            foreach ($missing as [$table, $key, $records, $flag, $fallback]) {
                $rows = $records->orderBy('r.organization_id')->orderBy('r.created_at')->orderBy('r.id')
                    ->get(['r.id', 'r.organization_id', 'r.name']);
                $taken = [];
                foreach ($rows as $row) {
                    $org = (string) $row->organization_id;
                    $taken[$org] ??= array_fill_keys(
                        DB::table($table)->where('organization_id', $org)->selectRaw('lower(slug) as s')->pluck('s')->all(),
                        true,
                    );
                    $slug = Slug::suggest((string) $row->name, fn (string $candidate) => isset($taken[$org][$candidate]), 120, $fallback);
                    $taken[$org][$slug] = true;

                    DB::table($table)->insert([
                        'id' => (string) Str::uuid7(),
                        'organization_id' => $org,
                        $key => $row->id,
                        'slug' => $slug,
                        'created_at' => $now,
                        'updated_at' => $now,
                    ] + $flag);
                    $changed[$org] = true;
                }
            }
        });

        // Query-builder inserts fire no model events: refresh the cached storefront of each store touched.
        foreach (array_keys($changed) as $org) {
            app(StorefrontContentVersion::class)->bump($org);
        }
    }

    /**
     * Nothing to undo safely: after this runs the listings are indistinguishable from ones a
     * person set up, and removing them would take pages off the live store.
     */
    public function down(): void {}
};
