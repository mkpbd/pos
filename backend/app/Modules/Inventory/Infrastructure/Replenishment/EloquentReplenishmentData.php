<?php

namespace App\Modules\Inventory\Infrastructure\Replenishment;

use App\Modules\Inventory\Application\Contracts\ReplenishmentData;
use App\Modules\Inventory\Domain\MovementType;
use App\Modules\Inventory\Domain\TransferStatus;
use App\Modules\Inventory\Infrastructure\Models\ReplenishmentSettings;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Infrastructure\Persistence\WhereInChunks;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Aggregates over the module's own tables. The variant reorder level (the fallback rule) is
 * read from product_variants read-only, like the stock list's low-stock filter.
 */
class EloquentReplenishmentData implements ReplenishmentData
{
    /** Movements that count as units sold (outbound) or given back (inbound). */
    public const SALES_TYPES = [
        MovementType::Sale, MovementType::OnlineOrder,
        MovementType::SaleCancellation, MovementType::OnlineOrderCancel, MovementType::SaleReturn, MovementType::OnlineReturn,
    ];

    public function settings(string $organizationId): array
    {
        $row = ReplenishmentSettings::query()->withoutGlobalScope('organization')->where('organization_id', $organizationId)->first();

        return $row === null ? ReplenishmentSettings::DEFAULTS : [
            'source_store_id' => $row->source_store_id,
            'coverage_days' => $row->coverage_days,
            'velocity_days' => $row->velocity_days,
            'safety_days' => $row->safety_days,
            'write_off_approval_limit' => (string) $row->write_off_approval_limit,
            'forecast_method' => $row->forecast_method,
            'trend_min' => (string) $row->trend_min,
            'trend_max' => (string) $row->trend_max,
        ];
    }

    public function storeInputs(string $organizationId, string $storeId, CarbonImmutable $since, ?array $variantIds = null): array
    {
        // G1c: variant lists are chunked (WhereInChunks): a store of a large organization stocks
        // more variants than PostgreSQL allows bound parameters in one statement.
        $fetch = fn (Builder $q, string $column) => $variantIds === null ? $q->get() : WhereInChunks::get($q, $column, $variantIds);
        if ($variantIds === []) {
            return [];
        }

        $rules = $fetch(DB::table('stock_reorder_rules')->where('organization_id', $organizationId)->where('store_id', $storeId)->where('is_active', true)
            ->select(['variant_id', 'min_qty', 'max_qty']), 'variant_id')->keyBy('variant_id');
        $onHand = $fetch(DB::table('stock_levels')->where('organization_id', $organizationId)->where('store_id', $storeId)
            ->groupBy('variant_id')->selectRaw('variant_id, SUM(quantity) as total'), 'variant_id')->pluck('total', 'variant_id');
        $inTransit = $fetch(DB::table('stock_transfer_lines as l')
            ->join('stock_transfers as t', 't.id', '=', 'l.stock_transfer_id')
            ->where('t.organization_id', $organizationId)
            ->where('t.to_store_id', $storeId)
            ->where('t.status', TransferStatus::InTransit->value)
            ->groupBy('l.variant_id')->selectRaw('l.variant_id as variant_id, SUM(l.quantity) as total'), 'l.variant_id')->pluck('total', 'variant_id');
        $sold = $fetch(DB::table('stock_movements')
            ->where('organization_id', $organizationId)
            ->where('store_id', $storeId)
            ->whereIn('type', array_map(fn (MovementType $t) => $t->value, self::SALES_TYPES))
            ->where('created_at', '>=', $since)
            ->groupBy('variant_id')->selectRaw('variant_id, SUM(quantity) as total'), 'variant_id')->pluck('total', 'variant_id');

        $levels = fn () => DB::table('product_variants')->where('organization_id', $organizationId)->select(['id', 'reorder_level']);
        if ($variantIds === null) {
            // Variants with a reorder level, plus those with a rule, sales or stock in the store.
            $reorderLevels = $levels()->where('reorder_level', '>', 0)->pluck('reorder_level', 'id');
            $others = $rules->keys()->merge($sold->keys())->merge($onHand->keys())->unique()->reject(fn ($id) => $reorderLevels->has($id))->values()->all();
            foreach (WhereInChunks::get($levels(), 'id', $others) as $row) {
                $reorderLevels->put($row->id, $row->reorder_level);
            }
        } else {
            $reorderLevels = WhereInChunks::get($levels(), 'id', $variantIds)->pluck('reorder_level', 'id');
        }

        $candidates = $variantIds ?? collect($reorderLevels)->filter(fn ($level) => Decimal::compare(self::q($level), '0') > 0)->keys()
            ->merge($rules->keys())
            ->merge($sold->keys())
            ->merge($onHand->filter(fn ($q) => Decimal::isNegative(self::q($q)))->keys())
            ->unique()->values()->all();

        $inputs = [];
        foreach ($candidates as $variantId) {
            if (! $reorderLevels->has($variantId)) {
                continue; // not a variant of this organization
            }
            $rule = $rules->get($variantId);
            $net = Decimal::negate(self::q($sold->get($variantId)), 3);
            $inputs[$variantId] = [
                'on_hand' => self::q($onHand->get($variantId)),
                'in_transit' => self::q($inTransit->get($variantId)),
                'sold' => Decimal::isNegative($net) ? '0.000' : $net,
                'min_qty' => self::q($rule !== null ? $rule->min_qty : $reorderLevels->get($variantId)),
                'max_qty' => $rule !== null && $rule->max_qty !== null ? self::q($rule->max_qty) : null,
                'has_rule' => $rule !== null,
            ];
        }

        return $inputs;
    }

    public function lastYearSales(string $organizationId, string $storeId, CarbonImmutable $now, int $velocityDays, array $windowDays): array
    {
        $windowDays = array_values(array_unique(array_filter($windowDays, fn (int $d) => $d > 0)));
        if ($windowDays === []) {
            return [];
        }
        $yearAgo = $now->subDays(364);
        $baseStart = $yearAgo->subDays($velocityDays);
        $historyCutoff = $now->subDays(365);
        $types = array_map(fn (MovementType $t) => $t->value, self::SALES_TYPES);
        $typeList = implode(', ', array_fill(0, count($types), '?'));

        // One pass over last year's ranges of the store's sales (index on organization_id,
        // created_at); a column per window length. The history check probes the
        // (store_id, variant_id, created_at) index once per variant that sold in those ranges.
        $columns = ['m.variant_id', 'SUM(m.quantity) FILTER (WHERE m.created_at < ?) AS base'];
        $bindings = [$yearAgo];
        foreach ($windowDays as $i => $days) {
            $columns[] = "SUM(m.quantity) FILTER (WHERE m.created_at >= ? AND m.created_at < ?) AS w{$i}";
            array_push($bindings, $yearAgo, $yearAgo->addDays($days));
        }
        $columns[] = "EXISTS (SELECT 1 FROM stock_movements h WHERE h.store_id = ? AND h.variant_id = m.variant_id AND h.type IN ({$typeList}) AND h.created_at <= ?) AS has_history";
        array_push($bindings, $storeId, ...$types);
        $bindings[] = $historyCutoff;

        $rows = DB::table('stock_movements as m')
            ->selectRaw(implode(', ', $columns), $bindings)
            ->where('m.organization_id', $organizationId)
            ->where('m.store_id', $storeId)
            ->whereIn('m.type', $types)
            ->where('m.created_at', '>=', $baseStart)
            ->where('m.created_at', '<', $yearAgo->addDays(max($windowDays)))
            ->groupBy('m.variant_id')
            ->get();

        $net = function (mixed $sum): string {
            $value = Decimal::negate(self::q($sum), 3);

            return Decimal::isNegative($value) ? '0.000' : $value;
        };
        $result = [];
        foreach ($rows as $row) {
            $windows = [];
            foreach ($windowDays as $i => $days) {
                $windows[$days] = $net($row->{'w'.$i});
            }
            $result[$row->variant_id] = ['base' => $net($row->base), 'windows' => $windows, 'has_history' => (bool) $row->has_history];
        }

        return $result;
    }

    private static function q(mixed $value): string
    {
        return Decimal::round($value === null ? '0' : self::plain((string) $value), 3);
    }

    /** Normalizes driver output (SQLite may return floats such as "1.0E-3" or ints). */
    private static function plain(string $value): string
    {
        return is_numeric($value) && preg_match('/[eE]/', $value) ? number_format((float) $value, 6, '.', '') : $value;
    }
}
