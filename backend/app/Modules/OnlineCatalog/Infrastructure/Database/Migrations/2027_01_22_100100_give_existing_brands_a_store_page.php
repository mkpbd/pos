<?php

use App\Modules\Shared\Application\Contracts\StorefrontContentVersion;
use App\Modules\Shared\Domain\Slug;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * WEB1 for brands: every brand is on the online store by default. New ones get their listing
 * when they are created (GiveNewRecordsAStorePage); this gives each existing brand that was
 * never set up for the web a visible listing with a slug from its name. Brands that already
 * have a listing are left exactly as they are, so hidden brands stay hidden. Data only
 * (inserts); safe to run again — it only fills what is still missing.
 */
return new class extends Migration
{
    public function up(): void
    {
        $now = now();
        $changed = [];

        DB::transaction(function () use ($now, &$changed) {
            $rows = DB::table('brands as r')
                ->leftJoin('brand_listings as l', 'l.brand_id', '=', 'r.id')
                ->whereNull('l.id')
                ->orderBy('r.organization_id')->orderBy('r.created_at')->orderBy('r.id')
                ->get(['r.id', 'r.organization_id', 'r.name']);

            $taken = [];
            foreach ($rows as $row) {
                $org = (string) $row->organization_id;
                $taken[$org] ??= array_fill_keys(
                    DB::table('brand_listings')->where('organization_id', $org)->selectRaw('lower(slug) as s')->pluck('s')->all(),
                    true,
                );
                $slug = Slug::suggest((string) $row->name, fn (string $candidate) => isset($taken[$org][$candidate]), 120, 'brand');
                $taken[$org][$slug] = true;

                DB::table('brand_listings')->insert([
                    'id' => (string) Str::uuid7(),
                    'organization_id' => $org,
                    'brand_id' => $row->id,
                    'slug' => $slug,
                    'is_visible' => true,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
                $changed[$org] = true;
            }
        });

        // Query-builder inserts fire no model events: refresh the cached storefront of each store touched.
        foreach (array_keys($changed) as $org) {
            app(StorefrontContentVersion::class)->bump($org);
        }
    }

    /**
     * Nothing to undo safely: the listings are indistinguishable from ones a person set up, and
     * removing them would take brand pages off the live store.
     */
    public function down(): void {}
};
