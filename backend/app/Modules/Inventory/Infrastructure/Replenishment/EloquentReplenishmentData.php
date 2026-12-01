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
            $inputs[$variantId] = self::input($onHand->get($variantId), $inTransit->get($variantId), $sold->get($variantId),
                $rule !== null, $rule?->min_qty, $rule?->max_qty, $reorderLevels->get($variantId));
        }

        return $inputs;
    }

    public function reorderCandidates(string $organizationId, string $storeId, CarbonImmutable $since, array $bound, ?array $variantIds = null): array
    {
        if ($variantIds === []) {
            return [];
        }
        // Given variants: one array parameter (a uuid[] literal of ids read from the database).
        $only = $variantIds === null ? '' : ' AND variant_id = ANY(?::uuid[])';
        $ids = $variantIds === null ? [] : ['{'.implode(',', $variantIds).'}'];
        $types = array_map(fn (MovementType $t) => $t->value, self::SALES_TYPES);
        $in = implode(', ', array_fill(0, count($types), '?'));
        $lastYear = $bound['last_year'];
        $lastYearCte = $lastYear === null ? '' : ", ly AS (
                SELECT variant_id, -SUM(quantity) AS q FROM stock_movements
                WHERE organization_id = ? AND store_id = ? AND type IN ({$in}) AND quantity < 0 AND created_at >= ? AND created_at < ?{$only}
                GROUP BY variant_id)";

        // The aggregates of storeInputs() in one statement: its selection without ids (a reorder
        // level, a rule, sales or negative stock), then the bound.
        $rows = DB::select("
            WITH sold AS (
                SELECT variant_id, SUM(quantity) AS q FROM stock_movements
                WHERE organization_id = ? AND store_id = ? AND type IN ({$in}) AND created_at >= ?{$only}
                GROUP BY variant_id
            ), on_hand AS (
                SELECT variant_id, SUM(quantity) AS q FROM stock_levels WHERE organization_id = ? AND store_id = ?{$only} GROUP BY variant_id
            ), in_transit AS (
                SELECT l.variant_id, SUM(l.quantity) AS q FROM stock_transfer_lines l JOIN stock_transfers t ON t.id = l.stock_transfer_id
                WHERE t.organization_id = ? AND t.to_store_id = ? AND t.status = ? GROUP BY l.variant_id
            ), rules AS (
                SELECT variant_id, min_qty, max_qty FROM stock_reorder_rules WHERE organization_id = ? AND store_id = ? AND is_active{$only}
            ){$lastYearCte}
            SELECT v.id, v.reorder_level, h.q AS on_hand, t.q AS in_transit, s.q AS sold, r.variant_id IS NOT NULL AS has_rule, r.min_qty, r.max_qty
            FROM product_variants v
            LEFT JOIN rules r ON r.variant_id = v.id
            LEFT JOIN sold s ON s.variant_id = v.id
            LEFT JOIN on_hand h ON h.variant_id = v.id
            LEFT JOIN in_transit t ON t.variant_id = v.id
            ".($lastYear === null ? '' : 'LEFT JOIN ly ON ly.variant_id = v.id').'
            WHERE v.organization_id = ?'.($variantIds === null ? '' : ' AND v.id = ANY(?::uuid[])').'
              AND (v.reorder_level > 0 OR r.variant_id IS NOT NULL OR s.variant_id IS NOT NULL OR h.q < 0)
              AND COALESCE(h.q, 0) + COALESCE(t.q, 0) <= GREATEST(COALESCE(r.min_qty, v.reorder_level, 0),
                  (GREATEST(-COALESCE(s.q, 0), 0) * ?::numeric / ?::numeric + '.($lastYear === null ? '0' : 'COALESCE(ly.q, 0) * ?::numeric').') * ?::numeric) + 2',
            [
                $organizationId, $storeId, ...$types, $since, ...$ids,
                $organizationId, $storeId, ...$ids,
                $organizationId, $storeId, TransferStatus::InTransit->value,
                $organizationId, $storeId, ...$ids,
                ...($lastYear === null ? [] : [$organizationId, $storeId, ...$types, $lastYear['from'], $lastYear['to'], ...$ids]),
                $organizationId, ...$ids,
                (string) $bound['cover_days'], (string) $bound['velocity_days'],
                ...($lastYear === null ? [] : [$lastYear['trend']]),
                $bound['factor'],
            ]);

        $inputs = [];
        foreach ($rows as $row) {
            $inputs[(string) $row->id] = self::input($row->on_hand, $row->in_transit, $row->sold, (bool) $row->has_rule, $row->min_qty, $row->max_qty, $row->reorder_level);
        }

        return $inputs;
    }

    /**
     * One variant's inputs from the raw sums (null = no rows) and its rule or reorder level.
     *
     * @return array{on_hand: string, in_transit: string, sold: string, min_qty: string, max_qty: ?string, has_rule: bool}
     */
    private static function input(mixed $onHand, mixed $inTransit, mixed $sold, bool $hasRule, mixed $minQty, mixed $maxQty, mixed $reorderLevel): array
    {
        $net = Decimal::negate(self::q($sold), 3);

        return [
            'on_hand' => self::q($onHand),
            'in_transit' => self::q($inTransit),
            'sold' => Decimal::isNegative($net) ? '0.000' : $net,
            'min_qty' => self::q($hasRule ? $minQty : $reorderLevel),
            'max_qty' => $hasRule && $maxQty !== null ? self::q($maxQty) : null,
            'has_rule' => $hasRule,
        ];
    }

    public function lastYearSales(string $organizationId, string $storeId, CarbonImmutable $now, int $velocityDays, array $windowDays, ?array $variantIds = null): array
    {
        $windowDays = array_values(array_unique(array_filter($windowDays, fn (int $d) => $d > 0)));
        if ($windowDays === [] || $variantIds === []) {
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

        $query = DB::table('stock_movements as m')
            ->selectRaw(implode(', ', $columns), $bindings)
            ->where('m.organization_id', $organizationId)
            ->where('m.store_id', $storeId)
            ->whereIn('m.type', $types)
            ->where('m.created_at', '>=', $baseStart)
            ->where('m.created_at', '<', $yearAgo->addDays(max($windowDays)))
            ->groupBy('m.variant_id');
        // H2b: only the given variants (the history probe runs once per group).
        $rows = $variantIds === null ? $query->get() : WhereInChunks::get($query, 'm.variant_id', $variantIds);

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
