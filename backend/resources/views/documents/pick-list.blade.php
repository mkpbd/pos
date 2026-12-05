{{-- SC7: a pick list (web orders or a stock transfer) in walking order: $title, $number, $meta, $lines and, for web orders, the per-order breakdown and $orders. --}}
<!doctype html>
<html lang="{{ app()->getLocale() }}">
<head>
<meta charset="utf-8">
<title>{{ $title }} {{ $number }}</title>
<style>
@include('documents.styles')
.check { width: 18px; }
.box { display: inline-block; width: 11px; height: 11px; border: 1px solid #52606d; }
.location { font-weight: 600; white-space: nowrap; }
.muted { color: #52606d; }
h2 { font-size: 11pt; font-weight: 600; margin: 14px 0 6px; }
</style>
</head>
<body>
@include('documents.letterhead', ['title' => $title, 'number' => $number, 'meta' => $meta])

<table>
    <thead>
        <tr>
            <th class="check"></th>
            <th>{{ __('documents.location') }}</th>
            <th>{{ __('documents.item') }}</th>
            <th>{{ __('documents.pick.sku_barcode') }}</th>
            <th>{{ __('documents.batch_expiry') }}</th>
            <th class="right">{{ __('documents.quantity') }}</th>
            @if ($orders !== null)
                <th>{{ __('documents.pick.orders') }}</th>
            @endif
        </tr>
    </thead>
    <tbody>
        @foreach ($lines as $line)
            <tr>
                <td class="check"><span class="box"></span></td>
                <td><span class="location">{{ $line['location'] }}</span>@if ($line['overflow'] !== '')<br><small class="muted">{{ __('documents.pick.also', ['locations' => $line['overflow']]) }}</small>@endif</td>
                <td>{{ $line['name'] }}</td>
                <td>{{ $line['sku'] }}@if ($line['barcode'])<br><small class="muted">{{ $line['barcode'] }}</small>@endif</td>
                <td>{{ $line['batch'] ?? '' }}@if ($line['expires_on'])<br><small>{{ __('documents.exp', ['date' => $line['expires_on']]) }}</small>@endif</td>
                <td class="right">{{ $line['quantity'] }}</td>
                @if ($orders !== null)
                    <td><small>{{ $line['breakdown'] }}</small></td>
                @endif
            </tr>
        @endforeach
    </tbody>
</table>

@if ($orders !== null)
    <h2>{{ __('documents.pick.orders') }}</h2>
    <table>
        <thead>
            <tr>
                <th class="check"></th>
                <th>{{ __('documents.pick.order') }}</th>
                <th>{{ __('documents.pick.customer') }}</th>
                <th class="right">{{ __('documents.pick.items') }}</th>
            </tr>
        </thead>
        <tbody>
            @foreach ($orders as $order)
                <tr>
                    <td class="check"><span class="box"></span></td>
                    <td>{{ $order['number'] }}</td>
                    <td>{{ $order['customer_name'] }}</td>
                    <td class="right">{{ $order['item_count'] }}</td>
                </tr>
            @endforeach
        </tbody>
    </table>
@endif

@if (! empty($note))
    <div class="notes"><p class="label">{{ __('documents.note') }}</p>{{ $note }}</div>
@endif

<section class="signatures">
    <div>{{ __('documents.pick.picked_by') }}</div>
    <div>{{ __('documents.checked_by') }}</div>
</section>
</body>
</html>
