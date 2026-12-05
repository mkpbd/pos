<!doctype html>
<html lang="{{ app()->getLocale() }}">
<head>
<meta charset="utf-8">
<title>{{ __('documents.debit.title') }} {{ $return['number'] }}</title>
<style>
@include('documents.styles')
</style>
</head>
<body>
@include('documents.letterhead', ['title' => __('documents.debit.title'), 'number' => $return['number'], 'meta' => [__('documents.date_line', ['date' => $return['date']])]])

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
        <p class="label">{{ __('documents.debit.against') }}</p>
        @if ($return['receipt_number'])
            <p class="value">{{ __('documents.goods_receipt') }} <strong>{{ $return['receipt_number'] }}</strong></p>
            @if ($return['invoice_number'])
                <p class="value">{{ __('documents.supplier_invoice') }} <strong>{{ $return['invoice_number'] }}</strong></p>
            @endif
        @else
            <p class="value">—</p>
        @endif
    </div>
    <div>
        <p class="label">{{ __('documents.reason') }}</p>
        <p class="value">{{ $return['reason'] }}</p>
    </div>
</section>

<table>
    <thead>
        <tr>
            <th class="right">#</th>
            <th>{{ __('documents.sku') }}</th>
            <th>{{ __('documents.item') }}</th>
            <th class="right">{{ __('documents.quantity') }}</th>
            <th class="right">{{ __('documents.unit_cost') }}</th>
            <th class="right">{{ __('documents.debit.value') }}</th>
            <th class="right">{{ __('documents.debit.vat_pct') }}</th>
            <th class="right">{{ __('documents.debit.vat') }}</th>
            <th class="right">{{ __('documents.line_total') }}</th>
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
                    @if ($line['serials'] !== [])
                        <br><span style="color:#52606d">{{ __('documents.debit.serials', ['serials' => implode(', ', $line['serials'])]) }}</span>
                    @endif
                </td>
                <td class="right">{{ $line['quantity'] }} {{ $line['unit'] }}</td>
                <td class="right">{{ $line['unit_cost'] }}</td>
                <td class="right">{{ $line['value'] }}</td>
                <td class="right">{{ $line['tax_rate'] }}</td>
                <td class="right">{{ $line['tax'] }}</td>
                <td class="right">{{ $line['total'] }}</td>
            </tr>
        @endforeach
    </tbody>
</table>

<table class="totals">
    <tr><td>{{ __('documents.debit.value_excl') }}</td><td class="right">{{ $return['subtotal'] }}</td></tr>
    <tr><td>{{ __('documents.debit.vat') }}</td><td class="right">{{ $return['tax_total'] }}</td></tr>
    <tr class="grand"><td>{{ __('documents.debit.total', ['currency' => $return['currency']]) }}</td><td class="right">{{ $return['total'] }}</td></tr>
</table>

@if (! empty($return['notes']))
    <div class="notes"><p class="label">{{ __('documents.notes') }}</p>{{ $return['notes'] }}</div>
@endif

<section class="signatures">
    <div>{{ __('documents.prepared_by') }}</div>
    <div>{{ __('documents.authorised_by') }}</div>
    <div>{{ __('documents.debit.received_by_supplier') }}</div>
</section>
</body>
</html>
