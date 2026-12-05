<!doctype html>
<html lang="{{ app()->getLocale() }}">
<head>
<meta charset="utf-8">
<title>{{ __('documents.grn.title') }} {{ $receipt['number'] }}</title>
<style>
@include('documents.styles')
</style>
</head>
<body>
@include('documents.letterhead', ['title' => __('documents.grn.title'), 'number' => $receipt['number'], 'meta' => [__('documents.date_line', ['date' => $receipt['date']])]])

<section class="parties">
    <div>
        <p class="label">{{ __('documents.supplier') }}</p>
        @if ($supplier)
            <p class="value"><strong>{{ $supplier['name'] }}</strong> ({{ $supplier['code'] }})</p>
            @if (! empty($supplier['address']))
                <p class="value">{{ $supplier['address'] }}</p>
            @endif
        @endif
    </div>
    <div>
        <p class="label">{{ __('documents.supplier_invoice') }}</p>
        <p class="value"><strong>{{ $receipt['invoice_number'] ?? '—' }}</strong></p>
        <p class="value">{{ __('documents.grn.invoice_date', ['date' => $receipt['invoice_date']]) }}</p>
        @if ($receipt['due_date'])
            <p class="value">{{ __('documents.grn.due', ['date' => $receipt['due_date']]) }}</p>
        @endif
    </div>
    <div>
        <p class="label">{{ __('documents.grn.received_into') }}</p>
        <p class="value"><strong>{{ $store }}</strong></p>
        @if ($receipt['order_number'])
            <p class="label" style="margin-top:4px">{{ __('documents.purchase_order') }}</p>
            <p class="value">{{ $receipt['order_number'] }}</p>
        @endif
    </div>
</section>

<table>
    <thead>
        <tr>
            <th class="right">#</th>
            <th>{{ __('documents.sku') }}</th>
            <th>{{ __('documents.item') }}</th>
            <th class="right">{{ __('documents.quantity') }}</th>
            <th class="right">{{ __('documents.free_qty') }}</th>
            <th class="right">{{ __('documents.unit_cost') }}</th>
            <th class="right">{{ __('documents.disc_pct') }}</th>
            <th class="right">{{ __('documents.grn.effective_cost') }}</th>
            <th class="right">{{ __('documents.tax') }}</th>
            <th class="right">{{ __('documents.line_total') }}</th>
        </tr>
    </thead>
    <tbody>
        @foreach ($lines as $i => $line)
            <tr>
                <td class="right">{{ $i + 1 }}</td>
                <td>{{ $line['sku'] }}</td>
                <td>{{ $line['name'] }}</td>
                <td class="right">{{ $line['quantity'] }} {{ $line['unit'] }}@if ($line['pack'])<br><span style="color:#52606d">{{ $line['pack'] }}</span>@endif @if ($line['rejected'])<br><span style="color:#52606d">{{ __('documents.grn.rejected', ['quantity' => $line['rejected'], 'reason' => $line['rejection_reason']]) }}</span>@endif</td>
                <td class="right">{{ $line['bonus'] }}</td>
                <td class="right">@if ($line['pack_cost']){{ $line['pack_cost'] }}<br><span style="color:#52606d">{{ $line['unit_cost'] }} / {{ $line['unit'] ?: __('documents.unit') }}</span>@else{{ $line['unit_cost'] }}@endif</td>
                <td class="right">{{ $line['discount'] }}</td>
                <td class="right">{{ $line['effective_cost'] }}</td>
                <td class="right">{{ $line['tax'] }}</td>
                <td class="right">{{ $line['total'] }}</td>
            </tr>
        @endforeach
    </tbody>
</table>

@if ($charges !== [])
    <p class="label" style="margin-top:10px">{{ __('documents.grn.charges') }}</p>
    <table>
        <thead>
            <tr><th>{{ __('documents.grn.charge') }}</th><th>{{ __('documents.grn.description') }}</th><th class="right">{{ __('documents.grn.amount') }}</th><th class="right">{{ __('documents.tax') }}</th></tr>
        </thead>
        <tbody>
            @foreach ($charges as $charge)
                <tr>
                    <td>{{ $charge['type'] }}</td>
                    <td>{{ $charge['description'] }}</td>
                    <td class="right">{{ $charge['amount'] }}</td>
                    <td class="right">{{ $charge['tax'] }}</td>
                </tr>
            @endforeach
        </tbody>
    </table>
@endif

<table class="totals">
    @if ($receipt['bill_discount_total'] !== null)
        <tr><td>{{ __('documents.grn.goods_before_discount') }}</td><td class="right">{{ $receipt['gross_subtotal'] }}</td></tr>
        <tr><td>{{ $receipt['bill_discount_label'] }}</td><td class="right">-{{ $receipt['bill_discount_total'] }}</td></tr>
    @endif
    <tr><td>{{ __('documents.grn.goods_subtotal') }}</td><td class="right">{{ $receipt['subtotal'] }}</td></tr>
    <tr><td>{{ __('documents.grn.goods_tax') }}</td><td class="right">{{ $receipt['tax_total'] }}</td></tr>
    <tr><td>{{ __('documents.grn.goods_total') }}</td><td class="right">{{ $receipt['total'] }}</td></tr>
    @if ($charges !== [])
        <tr><td>{{ __('documents.grn.charges') }}</td><td class="right">{{ $receipt['charges_total'] }}</td></tr>
        <tr><td>{{ __('documents.grn.charges_tax') }}</td><td class="right">{{ $receipt['charges_tax_total'] }}</td></tr>
    @endif
    <tr class="grand"><td>{{ __('documents.grn.payable', ['currency' => $receipt['currency']]) }}</td><td class="right">{{ $receipt['payable_total'] }}</td></tr>
</table>

@if (! empty($receipt['notes']))
    <div class="notes"><p class="label">{{ __('documents.notes') }}</p>{{ $receipt['notes'] }}</div>
@endif

<section class="signatures">
    <div>{{ __('documents.received_by') }}</div>
    <div>{{ __('documents.checked_by') }}</div>
</section>
</body>
</html>
