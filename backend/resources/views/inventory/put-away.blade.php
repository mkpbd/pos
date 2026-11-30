<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Put-away list {{ $number }}</title>
<style>
@include('documents.styles')
.location { font-weight: bold; white-space: nowrap; }
.none { color: #9a3412; font-style: italic; }
.check { width: 14px; height: 14px; border: 1px solid #52606d; display: inline-block; }
</style>
</head>
<body>
@include('documents.letterhead', [
    'title' => 'Put-away list',
    'number' => $number,
    'meta' => $meta,
])

<section class="parties">
    <div>
        <p class="label">Store</p>
        <p class="value"><strong>{{ $store }}</strong></p>
    </div>
    <div>
        <p class="label">{{ $sourceLabel }}</p>
        <p class="value">{{ $source }}</p>
    </div>
</section>

<table>
    <thead>
        <tr>
            <th class="right">#</th>
            <th>Location</th>
            <th>Overflow</th>
            <th>SKU</th>
            <th>Item</th>
            <th>Batch / expiry</th>
            <th class="right">Quantity</th>
            <th>Done</th>
        </tr>
    </thead>
    <tbody>
        @foreach ($lines as $i => $line)
            <tr>
                <td class="right">{{ $i + 1 }}</td>
                <td>@if ($line['location'])<span class="location">{{ $line['location'] }}</span>@else<span class="none">No location</span>@endif</td>
                <td>{{ $line['overflow'] }}</td>
                <td>{{ $line['sku'] }}</td>
                <td>{{ $line['name'] }}</td>
                <td>{{ $line['batch'] ?? '' }}@if ($line['expires_on'])<br><small>Exp. {{ $line['expires_on'] }}</small>@endif</td>
                <td class="right">{{ $line['quantity'] }} {{ $line['unit'] }}</td>
                <td><span class="check"></span></td>
            </tr>
        @endforeach
    </tbody>
</table>

<section class="signatures">
    <div>Put away by</div>
    <div>Checked by</div>
</section>
</body>
</html>
