<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Rejection note {{ $receipt['number'] }}</title>
<style>
@include('documents.styles')
</style>
</head>
<body>
@include('documents.letterhead', ['title' => 'Rejection note', 'number' => $receipt['number'], 'meta' => ['Date: '.$receipt['date']]])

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
        <p class="label">Delivery</p>
        <p class="value">Goods receipt <strong>{{ $receipt['number'] }}</strong></p>
        @if ($receipt['order_number'])
            <p class="value">Purchase order <strong>{{ $receipt['order_number'] }}</strong></p>
        @endif
        @if ($receipt['invoice_number'])
            <p class="value">Supplier invoice <strong>{{ $receipt['invoice_number'] }}</strong></p>
        @endif
    </div>
    <div>
        <p class="label">Received at</p>
        <p class="value">{{ $store }}</p>
    </div>
</section>

<p>The goods below were refused at the quality check and are returned with the delivery. They are not billed.</p>

<table>
    <thead>
        <tr>
            <th class="right">#</th>
            <th>SKU</th>
            <th>Item</th>
            <th class="right">Delivered</th>
            <th class="right">Accepted</th>
            <th class="right">Rejected</th>
            <th>Reason</th>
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
    <div>Returned to (driver)</div>
    <div>Checked by (store)</div>
</section>
</body>
</html>
