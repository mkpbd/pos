<?php

namespace App\Modules\Inventory\Application\Contracts;

use Carbon\CarbonImmutable;

/**
 * Inventory inputs of reorder suggestions (SC1): replenishment settings, and per store the
 * quantity on hand, inbound transfers, net units sold and the effective reorder rule.
 * Read-only; quantities are decimal strings with 3 decimals.
 */
interface ReplenishmentData
{
    /**
     * The organization's settings (defaults when never saved); SC6: with the write-off approval limit;
     * SC8: with the forecast method (`recent` | `seasonal`) and the trend clamp.
     *
     * @return array{source_store_id: ?string, coverage_days: int, velocity_days: int, safety_days: int, write_off_approval_limit: string, forecast_method: string, trend_min: string, trend_max: string}
     */
    public function settings(string $organizationId): array;

    /**
     * Per variant of the store: on hand (all batches), in transit (dispatched transfers into
     * the store not yet received), net units sold since `$since` (sales and web orders minus
     * returns and cancellations, from the stock ledger, never below zero) and the effective
     * rule — the store's active reorder rule, else the variant's reorder level as min and no max.
     *
     * Without `$variantIds` the candidates are variants with an active rule in the store, a
     * reorder level above zero, sales since `$since` or negative stock; with them exactly
     * those variants are returned (zeros where nothing is recorded).
     *
     * @param  list<string>|null  $variantIds
     * @return array<string, array{on_hand: string, in_transit: string, sold: string, min_qty: string, max_qty: ?string, has_rule: bool}>
     */
    public function storeInputs(string $organizationId, string $storeId, CarbonImmutable $since, ?array $variantIds = null): array;

    /**
     * H2b: storeInputs() without ids (the same selection and values), limited in one SQL
     * statement to the variants whose on hand + in transit is at most an upper bound of their
     * reorder point:
     *   max(min_qty, (sold × cover_days / velocity_days + last-year out × trend) × factor) + 2
     * `sold` as in storeInputs(); `last-year out`: units sold out (outbound sales movements, no
     * returns netted) in [last_year.from, last_year.to), 0 without `last_year`. The caller
     * chooses the bound; this only evaluates it. With `$variantIds`, only those variants.
     *
     * @param  array{cover_days: int, velocity_days: int, factor: string, last_year: ?array{from: CarbonImmutable, to: CarbonImmutable, trend: string}}  $bound
     * @param  list<string>|null  $variantIds
     * @return array<string, array{on_hand: string, in_transit: string, sold: string, min_qty: string, max_qty: ?string, has_rule: bool}>
     */
    public function reorderCandidates(string $organizationId, string $storeId, CarbonImmutable $since, array $bound, ?array $variantIds = null): array;

    /**
     * SC8: last year's net units sold per variant of the store, in ONE grouped query, shifted
     * 364 days back from `$now` (whole weeks, so weekdays line up):
     * - `base`: the `$velocityDays` before that point (last year's counterpart of `sold`);
     * - `windows[D]`: the D days from that point, for every requested D (the days an order covers);
     * - `has_history`: the variant's first sale in the store is at least 365 days old.
     * Only variants with sales in those ranges are returned (H2b: of `$variantIds` when given);
     * quantities never below zero.
     *
     * @param  list<int>  $windowDays
     * @param  list<string>|null  $variantIds
     * @return array<string, array{base: string, windows: array<int, string>, has_history: bool}>
     */
    public function lastYearSales(string $organizationId, string $storeId, CarbonImmutable $now, int $velocityDays, array $windowDays, ?array $variantIds = null): array;
}
