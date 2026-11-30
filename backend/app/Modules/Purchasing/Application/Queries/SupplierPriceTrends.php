<?php

namespace App\Modules\Purchasing\Application\Queries;

use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Suppliers\Application\Contracts\SupplierDirectory;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * SC8 §3: a variant's supplier price history (points and per-supplier stats) and the 90-day
 * price change of supplier catalog rows.
 *
 * - The 90-day change compares the latest point with the latest one on or before the day 90
 *   days ago (organization-local): (latest − then) ÷ then × 100, 2 decimals; null without a
 *   point that old (or when it was free). It ignores the requested date range.
 * - The stats (last, min, max, average of the points) cover the requested range.
 * - The cheapest current supplier: the lowest latest price among active suppliers in the
 *   result (the more recent price wins a tie).
 */
class SupplierPriceTrends
{
    public const CHANGE_DAYS = 90;

    public function __construct(
        private readonly SupplierDirectory $suppliers,
        private readonly OrganizationDate $dates,
    ) {}

    /**
     * @param  array{supplier_id?: ?string, from?: ?string, to?: ?string}  $filters
     * @return array<string, mixed>
     */
    public function forVariant(string $organizationId, string $variantId, array $filters = []): array
    {
        $points = DB::table('supplier_price_history')
            ->where('organization_id', $organizationId)
            ->where('variant_id', $variantId)
            ->when($filters['supplier_id'] ?? null, fn ($q, string $id) => $q->where('supplier_id', $id))
            ->when($filters['from'] ?? null, fn ($q, string $from) => $q->where('recorded_on', '>=', $from))
            ->when($filters['to'] ?? null, fn ($q, string $to) => $q->where('recorded_on', '<=', $to))
            ->orderBy('recorded_on')->orderBy('created_at')->orderBy('id')
            ->get(['supplier_id', 'unit_cost', 'source_type', 'source_id', 'recorded_on'])
            ->map(fn (object $p) => [
                'supplier_id' => $p->supplier_id,
                'unit_cost' => Decimal::round((string) $p->unit_cost, 4),
                'source_type' => $p->source_type,
                'source_id' => $p->source_id,
                'recorded_on' => substr((string) $p->recorded_on, 0, 10),
            ])->all();

        $supplierIds = array_values(array_unique(array_column($points, 'supplier_id')));
        $contacts = $this->suppliers->contacts($organizationId, $supplierIds);
        $changes = $this->changes($organizationId, $supplierIds, [$variantId]);

        $stats = [];
        foreach ($supplierIds as $supplierId) {
            $own = array_values(array_filter($points, fn (array $p) => $p['supplier_id'] === $supplierId));
            $costs = array_column($own, 'unit_cost');
            $last = $own[count($own) - 1];
            $sum = array_reduce($costs, fn (string $carry, string $c) => Decimal::add($carry, $c, 4), '0');
            $contact = $contacts[$supplierId] ?? null;
            $stats[] = [
                'supplier' => $contact === null ? ['id' => $supplierId, 'code' => null, 'name' => null] : ['id' => $contact['id'], 'code' => $contact['code'], 'name' => $contact['name']],
                'active' => $contact !== null && $contact['is_active'] && ! $contact['archived'],
                'points' => count($own),
                'last' => $last['unit_cost'],
                'last_recorded_on' => $last['recorded_on'],
                'min' => array_reduce($costs, fn (?string $m, string $c) => $m === null ? $c : Decimal::min($m, $c)),
                'max' => array_reduce($costs, fn (?string $m, string $c) => $m === null ? $c : Decimal::max($m, $c)),
                'average' => Decimal::div($sum, (string) count($costs), 4),
                'change_90d_percent' => $changes[$supplierId.'|'.$variantId] ?? null,
            ];
        }

        $cheapest = null;
        foreach ($stats as $row) {
            if (! $row['active']) {
                continue;
            }
            $compare = $cheapest === null ? -1 : Decimal::compare($row['last'], $cheapest['unit_cost']);
            if ($compare < 0 || ($compare === 0 && $row['last_recorded_on'] > $cheapest['recorded_on'])) {
                $cheapest = ['supplier' => $row['supplier'], 'unit_cost' => $row['last'], 'recorded_on' => $row['last_recorded_on']];
            }
        }

        return [
            'variant_id' => $variantId,
            'points' => $points,
            'suppliers' => array_map(function (array $row) {
                unset($row['active']);

                return $row;
            }, $stats),
            'cheapest_supplier' => $cheapest,
        ];
    }

    /**
     * The 90-day change % per supplier and variant ("supplier|variant" → percent or null).
     *
     * @param  list<string>  $supplierIds
     * @param  list<string>  $variantIds
     * @return array<string, ?string>
     */
    public function changes(string $organizationId, array $supplierIds, array $variantIds): array
    {
        if ($supplierIds === [] || $variantIds === []) {
            return [];
        }
        $cutoff = CarbonImmutable::parse($this->dates->today())->subDays(self::CHANGE_DAYS)->toDateString();
        $latest = fn (?string $onOrBefore) => DB::table('supplier_price_history')
            ->selectRaw('DISTINCT ON (supplier_id, variant_id) supplier_id, variant_id, unit_cost')
            ->where('organization_id', $organizationId)
            ->whereIn('supplier_id', $supplierIds)
            ->whereIn('variant_id', $variantIds)
            ->when($onOrBefore, fn ($q, string $day) => $q->where('recorded_on', '<=', $day))
            ->orderBy('supplier_id')->orderBy('variant_id')->orderByDesc('recorded_on')->orderByDesc('created_at')->orderByDesc('id')
            ->get()
            ->mapWithKeys(fn (object $p) => [$p->supplier_id.'|'.$p->variant_id => (string) $p->unit_cost])
            ->all();

        $now = $latest(null);
        $then = $latest($cutoff);
        $changes = [];
        foreach ($now as $key => $cost) {
            $base = $then[$key] ?? null;
            $changes[$key] = $base === null || Decimal::isZero($base)
                ? null
                : Decimal::div(Decimal::mul(Decimal::sub($cost, $base, 4), '100', 6), $base, 2);
        }

        return $changes;
    }
}
