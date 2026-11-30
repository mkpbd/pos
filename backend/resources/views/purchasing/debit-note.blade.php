<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Debit note {{ $return['number'] }}</title>
<style>
@include('documents.styles')
</style>
</head>
<body>
@include('documents.letterhead', ['title' => 'Debit note', 'number' => $return['number'], 'meta' => ['Date: '.$return['date']]])

<section class="parties">
    <div>
        <p class="label">Supplier</p>
        @if ($supplier)
            <p class="value"><strong>{{ $supplier['name'] }}</strong> ({{ $supplier['code'] }})</p>
            @if (! empty($supplier['address']))
                <p class="value">{{ $supplier['address'] }}</p>
            @endif
            @if (! empty($supplier['tax_number']))
                <p class="value">BIN: {{ $supplier['tax_number'] }}</p>
            @endif
        @endif
    </div>
    <div>
        <p class="label">Against</p>
        @if ($return['receipt_number'])
            <p class="value">Goods receipt <strong>{{ $return['receipt_number'] }}</strong></p>
            @if ($return['invoice_number'])
                <p class="value">Supplier invoice <strong>{{ $return['invoice_number'] }}</strong></p>
            @endif
        @else
            <p class="value">—</p>
        @endif
    </div>
    <div>
        <p class="label">Reason</p>
        <p class="value">{{ $return['reason'] }}</p>
    </div>
</section>

<table>
    <thead>
        <tr>
            <th class="right">#</th>
            <th>SKU</th>
            <th>Item</th>
            <th class="right">Quantity</th>
            <th class="right">Unit cost</th>
            <th class="right">Value</th>
            <th class="right">VAT %</th>
            <th class="right">VAT</th>
            <th class="right">Line total</th>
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
                        <br><span style="color:#52606d">Batch {{ $line['batch'] }}</span>
                    @endif
                    @if ($line['serials'] !== [])
                        <br><span style="color:#52606d">Serials: {{ implode(', ', $line['serials']) }}</span>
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
    <tr><td>Value (excl. VAT)</td><td class="right">{{ $return['subtotal'] }}</td></tr>
    <tr><td>VAT</td><td class="right">{{ $return['tax_total'] }}</td></tr>
    <tr class="grand"><td>Debited to your account ({{ $return['currency'] }})</td><td class="right">{{ $return['total'] }}</td></tr>
</table>

@if (! empty($return['notes']))
    <div class="notes"><p class="label">Notes</p>{{ $return['notes'] }}</div>
@endif

<section class="signatures">
    <div>Prepared by</div>
    <div>Authorised by</div>
    <div>Received by (supplier)</div>
</section>
</body>
</html>
