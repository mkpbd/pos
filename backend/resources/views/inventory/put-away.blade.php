<!doctype html>
<html lang="{{ app()->getLocale() }}">
<head>
<meta charset="utf-8">
<title>{{ __('documents.put_away.title') }} {{ $number }}</title>
<style>
@include('documents.styles')
.location { font-weight: bold; white-space: nowrap; }
.none { color: #9a3412; font-style: italic; }
.check { width: 14px; height: 14px; border: 1px solid #52606d; display: inline-block; }
</style>
</head>
<body>
@include('documents.letterhead', [
    'title' => __('documents.put_away.title'),
    'number' => $number,
    'meta' => $meta,
])

<section class="parties">
    <div>
        <p class="label">{{ __('documents.store') }}</p>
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
            <th>{{ __('documents.location') }}</th>
            <th>{{ __('documents.put_away.overflow') }}</th>
            <th>{{ __('documents.sku') }}</th>
            <th>{{ __('documents.item') }}</th>
            <th>{{ __('documents.batch_expiry') }}</th>
            <th class="right">{{ __('documents.quantity') }}</th>
            <th>{{ __('documents.put_away.done') }}</th>
        </tr>
    </thead>
    <tbody>
        @foreach ($lines as $i => $line)
            <tr>
                <td class="right">{{ $i + 1 }}</td>
                <td>@if ($line['location'])<span class="location">{{ $line['location'] }}</span>@else<span class="none">{{ __('documents.put_away.no_location') }}</span>@endif</td>
                <td>{{ $line['overflow'] }}</td>
                <td>{{ $line['sku'] }}</td>
                <td>{{ $line['name'] }}</td>
                <td>{{ $line['batch'] ?? '' }}@if ($line['expires_on'])<br><small>{{ __('documents.exp', ['date' => $line['expires_on']]) }}</small>@endif</td>
                <td class="right">{{ $line['quantity'] }} {{ $line['unit'] }}</td>
                <td><span class="check"></span></td>
            </tr>
        @endforeach
    </tbody>
</table>

<section class="signatures">
    <div>{{ __('documents.put_away.by') }}</div>
    <div>{{ __('documents.checked_by') }}</div>
</section>
</body>
</html>
