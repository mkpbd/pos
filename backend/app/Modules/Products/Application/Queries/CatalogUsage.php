<?php

namespace App\Modules\Products\Application\Queries;

use App\Modules\Shared\Application\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;

/**
 * How many products use each category, brand, unit, tax rate and attribute of the organization,
 * for the Catalog page: shown next to each record, and used to explain before a delete that the
 * record is still in use. Archived products are counted apart: they are hidden from the lists but
 * still hold the record (its delete is refused while any product, archived or not, refers to it).
 *
 * A category counts products filed under it as their main or an extra category. An attribute
 * counts products with an option of the same name or slug ("Size" / "size"), as the online store
 * matches them.
 */
final class CatalogUsage
{
    public function __construct(private readonly TenantContext $tenant) {}

    /**
     * @return array{categories: array<string, array{products: int, archived: int}>, brands: array<string, array{products: int, archived: int}>, units: array<string, array{products: int, archived: int}>, tax_rates: array<string, array{products: int, archived: int}>, attributes: array<string, array{products: int, archived: int}>}
     */
    public function get(): array
    {
        $org = $this->tenant->requireOrganization();

        $byColumn = fn (string $column) => $this->counts(
            DB::table('products')->where('organization_id', $org)->whereNotNull($column)
                ->selectRaw("{$column} as id, count(*) filter (where deleted_at is null) as products, count(*) filter (where deleted_at is not null) as archived")
                ->groupBy($column)->get()
        );

        // Main and extra categories, each product once per category.
        $filed = DB::table('products')->where('organization_id', $org)->whereNotNull('category_id')->select('id', 'category_id', 'deleted_at')
            ->union(
                DB::table('product_extra_categories as x')->join('products as p', 'p.id', '=', 'x.product_id')
                    ->where('p.organization_id', $org)->select('p.id', 'x.category_id', 'p.deleted_at')
            );
        $categories = DB::query()->fromSub($filed, 'f')
            ->selectRaw('category_id as id, count(distinct id) filter (where deleted_at is null) as products, count(distinct id) filter (where deleted_at is not null) as archived')
            ->groupBy('category_id')->get();

        $attributes = DB::table('attributes as a')
            ->join('products as p', fn ($j) => $j->on('p.organization_id', '=', 'a.organization_id')
                ->whereRaw("jsonb_typeof(p.options) = 'array'")
                ->whereRaw("exists (select 1 from jsonb_array_elements(p.options) o where lower(o->>'name') in (lower(a.name), lower(a.slug)))"))
            ->where('a.organization_id', $org)
            ->selectRaw('a.id, count(*) filter (where p.deleted_at is null) as products, count(*) filter (where p.deleted_at is not null) as archived')
            ->groupBy('a.id')->get();

        return [
            'categories' => $this->counts($categories),
            'brands' => $byColumn('brand_id'),
            'units' => $byColumn('unit_id'),
            'tax_rates' => $byColumn('tax_rate_id'),
            'attributes' => $this->counts($attributes),
        ];
    }

    /**
     * @param  iterable<object{id: string, products: int|string, archived: int|string}>  $rows
     * @return array<string, array{products: int, archived: int}>
     */
    private function counts(iterable $rows): array
    {
        $out = [];
        foreach ($rows as $row) {
            $out[(string) $row->id] = ['products' => (int) $row->products, 'archived' => (int) $row->archived];
        }

        return $out;
    }
}
