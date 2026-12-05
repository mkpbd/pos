@php
    $supplierContact = array_values(array_filter([$supplier['contact_person'] ?? null, $supplier['email'] ?? null, $supplier['phone'] ?? null]));
@endphp
<!doctype html>
<html lang="{{ app()->getLocale() }}">
<head>
<meta charset="utf-8">
<title>{{ __('documents.po.title') }} {{ $order['number'] }}</title>
<style>
@include('documents.styles')
</style>
</head>
<body>
@include('documents.letterhead', ['title' => __('documents.po.title'), 'number' => $order['number'], 'meta' => [__('documents.date_line', ['date' => $order['date']])]])

<section class="parties">
    <div>
        <p class="label">{{ __('documents.supplier') }}</p>
        @if ($supplier)
            <p class="value"><strong>{{ $supplier['name'] }}</strong> ({{ $supplier['code'] }})</p>
            @if ($supplierContact !== [])
                <p class="value">{{ implode(' · ', $supplierContact) }}</p>
            @endif
            @if (! empty($supplier['address']))
                <p class="value">{{ $supplier['address'] }}</p>
            @endif
        @endif
    </div>
    <div>
        <p class="label">{{ __('documents.deliver_to') }}</p>
        <p class="value"><strong>{{ $deliverTo['name'] }}</strong></p>
        @if (! empty($deliverTo['address']))
            <p class="value">{{ $deliverTo['address'] }}</p>
        @endif
        @if (! empty($deliverTo['phone']))
            <p class="value">{{ $deliverTo['phone'] }}</p>
        @endif
    </div>
    <div>
        <p class="label">{{ __('documents.po.expected_delivery') }}</p>
        <p class="value"><strong>{{ $order['expected'] ?? '—' }}</strong></p>
        <p class="label" style="margin-top:4px">{{ __('documents.po.payment_terms') }}</p>
        <p class="value">{{ $order['payment_terms'] }}</p>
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
                <td class="right">{{ $line['quantity'] }} {{ $line['unit'] }}@if ($line['pack'])<br><span style="color:#52606d">{{ $line['pack'] }}</span>@endif</td>
                <td class="right">{{ $line['bonus'] }}</td>
                <td class="right">@if ($line['pack_cost']){{ $line['pack_cost'] }}<br><span style="color:#52606d">{{ $line['unit_cost'] }} / {{ $line['unit'] ?: __('documents.unit') }}</span>@else{{ $line['unit_cost'] }}@endif</td>
                <td class="right">{{ $line['discount'] }}</td>
                <td class="right">{{ $line['tax'] }}</td>
                <td class="right">{{ $line['total'] }}</td>
            </tr>
        @endforeach
    </tbody>
</table>

<table class="totals">
    <tr><td>{{ __('documents.po.subtotal') }}</td><td class="right">{{ $order['subtotal'] }}</td></tr>
    <tr><td>{{ __('documents.tax') }}</td><td class="right">{{ $order['tax_total'] }}</td></tr>
    <tr class="grand"><td>{{ __('documents.po.total', ['currency' => $order['currency']]) }}</td><td class="right">{{ $order['total'] }}</td></tr>
</table>

@if (! empty($order['notes']))
    <div class="notes"><p class="label">{{ __('documents.notes') }}</p>{{ $order['notes'] }}</div>
@endif

<p class="notes">{{ __('documents.po.quote', ['number' => $order['number']]) }}</p>
</body>
</html>
