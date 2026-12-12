<?php

namespace App\Modules\Webhooks\Infrastructure;

use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * WH1: the `data` of each webhook event, read straight from the owning modules' tables (a read
 * model, like Reports — nothing is written). Amounts are exact decimal strings, times UTC
 * ISO 8601. Customer contact details are left out: a receiver reads them through the API.
 * Null when the record is gone.
 */
final class EventPayloads
{
    /** @return array<string, mixed>|null */
    public function sale(string $organizationId, string $saleId): ?array
    {
        $s = DB::table('sales')->where('organization_id', $organizationId)->where('id', $saleId)->first();
        if ($s === null) {
            return null;
        }
        $lines = DB::table('sale_lines')->where('sale_id', $saleId)->orderBy('position')
            ->get(['variant_id', 'sku', 'product_name', 'variant_name', 'quantity', 'unit_price', 'discount_amount', 'invoice_discount_share', 'net_amount', 'tax_amount', 'line_total']);

        return ['sale' => [
            'id' => $s->id,
            'number' => $s->number,
            'status' => $s->status,
            'branch_id' => $s->branch_id,
            'store_id' => $s->store_id,
            'customer_id' => $s->customer_id,
            'sold_at' => self::utc($s->sold_at),
            'currency' => $s->currency,
            'subtotal' => (string) $s->subtotal,
            'discount_total' => Decimal::add((string) $s->item_discount_total, (string) $s->invoice_discount_total, 2),
            'tax_total' => (string) $s->tax_total,
            'total' => (string) $s->total,
            'paid_total' => (string) $s->paid_total,
            'due_total' => (string) $s->due_total,
            'lines' => $lines->map(fn ($l) => [
                'variant_id' => $l->variant_id,
                'sku' => $l->sku,
                'name' => $l->variant_name !== null && $l->variant_name !== '' ? $l->product_name.' — '.$l->variant_name : $l->product_name,
                'quantity' => (string) $l->quantity,
                'unit_price' => (string) $l->unit_price,
                'discount' => Decimal::add((string) $l->discount_amount, (string) $l->invoice_discount_share, 2),
                'net_amount' => (string) $l->net_amount,
                'tax_amount' => (string) $l->tax_amount,
                'line_total' => (string) $l->line_total,
            ])->all(),
        ]];
    }

    /** @return array<string, mixed>|null */
    public function order(string $organizationId, string $orderId): ?array
    {
        $o = DB::table('orders')->where('organization_id', $organizationId)->where('id', $orderId)->first();
        if ($o === null) {
            return null;
        }
        $lines = DB::table('order_lines')->where('order_id', $orderId)->orderBy('position')
            ->get(['variant_id', 'sku', 'product_name', 'variant_name', 'quantity', 'unit_price', 'line_total']);

        return ['order' => [
            'id' => $o->id,
            'number' => $o->number,
            'status' => $o->status,
            'payment_status' => $o->payment_status,
            'payment_method' => $o->payment_method,
            'channel' => $o->channel,
            'branch_id' => $o->branch_id,
            'store_id' => $o->store_id,
            'customer_id' => $o->customer_id,
            'placed_at' => self::utc($o->placed_at),
            'currency' => $o->currency,
            'subtotal' => (string) $o->subtotal,
            'discount_total' => (string) $o->discount_total,
            'shipping_total' => (string) $o->shipping_total,
            'tax_total' => (string) $o->tax_total,
            'total' => (string) $o->total,
            'paid_total' => (string) $o->paid_total,
            'lines' => $lines->map(fn ($l) => [
                'variant_id' => $l->variant_id,
                'sku' => $l->sku,
                'name' => $l->variant_name !== null && $l->variant_name !== '' ? $l->product_name.' — '.$l->variant_name : $l->product_name,
                'quantity' => (string) $l->quantity,
                'unit_price' => (string) $l->unit_price,
                'line_total' => (string) $l->line_total,
            ])->all(),
        ]];
    }

    /** @return array<string, mixed>|null */
    public function variant(string $organizationId, string $variantId): ?array
    {
        $v = DB::table('product_variants as v')->join('products as p', 'p.id', '=', 'v.product_id')
            ->where('v.organization_id', $organizationId)->where('v.id', $variantId)
            ->first(['v.id', 'v.sku', 'v.name as variant_name', 'p.id as product_id', 'p.name as product_name']);

        return $v === null ? null : [
            'variant_id' => $v->id,
            'product_id' => $v->product_id,
            'sku' => $v->sku,
            'name' => $v->variant_name !== null && $v->variant_name !== '' ? $v->product_name.' — '.$v->variant_name : $v->product_name,
        ];
    }

    private static function utc(mixed $at): ?string
    {
        return $at === null ? null : CarbonImmutable::parse((string) $at, 'UTC')->utc()->format('Y-m-d\TH:i:s\Z');
    }
}
