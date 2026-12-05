<!doctype html>
<html lang="{{ app()->getLocale() }}">
<head>
<meta charset="utf-8">
<title>{{ __('documents.rejection.title') }} {{ $receipt['number'] }}</title>
<style>
@include('documents.styles')
</style>
</head>
<body>
@include('documents.letterhead', ['title' => __('documents.rejection.title'), 'number' => $receipt['number'], 'meta' => [__('documents.date_line', ['date' => $receipt['date']])]])

<section class="parties">
    <div>
        <p class="label">{{ __('documents.supplier') }}</p>
        @if ($supplier)
            <p class="value"><strong>{{ $supplier['name'] }}</strong> ({{ $supplier['code'] }})</p>
            @if (! empty($supplier['address']))
                <p class="value">{{ $supplier['address'] }}</p>
            @endif
            @if (! empty($supplier['tax_number']))
                <p class="value">{{ __('documents.bin', ['number' => $supplier['tax_number']]) }}</p>
            @endif
        @endif
    </div>
    <div>
        <p class="label">{{ __('documents.rejection.delivery') }}</p>
        <p class="value">{{ __('documents.goods_receipt') }} <strong>{{ $receipt['number'] }}</strong></p>
        @if ($receipt['order_number'])
            <p class="value">{{ __('documents.purchase_order') }} <strong>{{ $receipt['order_number'] }}</strong></p>
        @endif
        @if ($receipt['invoice_number'])
            <p class="value">{{ __('documents.supplier_invoice') }} <strong>{{ $receipt['invoice_number'] }}</strong></p>
        @endif
    </div>
    <div>
        <p class="label">{{ __('documents.rejection.received_at') }}</p>
        <p class="value">{{ $store }}</p>
    </div>
</section>

<p>{{ __('documents.rejection.intro') }}</p>

<table>
    <thead>
        <tr>
            <th class="right">#</th>
            <th>{{ __('documents.sku') }}</th>
            <th>{{ __('documents.item') }}</th>
            <th class="right">{{ __('documents.rejection.delivered') }}</th>
            <th class="right">{{ __('documents.rejection.accepted') }}</th>
            <th class="right">{{ __('documents.rejection.rejected') }}</th>
            <th>{{ __('documents.reason') }}</th>
        </tr>
    </thead>
    <tbody>
        @foreach ($lines as $i => $line)
            <tr>
                <td class="right">{{ $i + 1 }}</td>
                <td>{{ $line['sku'] }}</td>
                <td>
                    {{ $line['name'] }}
                    @if ($line['batch'])
                        <br><span style="color:#52606d">{{ __('documents.batch', ['number' => $line['batch']]) }}</span>
                    @endif
                </td>
                <td class="right">{{ $line['delivered'] }} {{ $line['unit'] }}</td>
                <td class="right">{{ $line['accepted'] }}</td>
                <td class="right"><strong>{{ $line['rejected'] }}</strong></td>
                <td>
                    {{ $line['reason'] }}
                    @if (! empty($line['note']))
                        <br><span style="color:#52606d">{{ $line['note'] }}</span>
                    @endif
                </td>
            </tr>
        @endforeach
    </tbody>
</table>

<section class="signatures">
    <div>{{ __('documents.rejection.returned_to') }}</div>
    <div>{{ __('documents.rejection.checked_by_store') }}</div>
</section>
</body>
</html>
