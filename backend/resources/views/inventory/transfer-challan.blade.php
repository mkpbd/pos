<!doctype html>
<html lang="{{ app()->getLocale() }}">
<head>
<meta charset="utf-8">
<title>{{ __('documents.challan.title') }} {{ $transfer['number'] }}</title>
<style>
@include('documents.styles')
</style>
</head>
<body>
@include('documents.letterhead', [
    'title' => __('documents.challan.title'),
    'number' => $transfer['number'],
    'meta' => array_values(array_filter([
        __('documents.status_line', ['status' => $transfer['status']]),
        $transfer['dispatched_at'] ? __('documents.challan.dispatched', ['at' => $transfer['dispatched_at']]) : null,
        $transfer['received_at'] ? __('documents.challan.received', ['at' => $transfer['received_at']]) : null,
    ])),
])

<section class="parties">
    @foreach ([__('documents.challan.from') => $from, __('documents.challan.to') => $to] as $label => $party)
        <div>
            <p class="label">{{ $label }}</p>
            <p class="value"><strong>{{ $party['name'] }}</strong></p>
            @if (! empty($party['address']))
                <p class="value">{{ $party['address'] }}</p>
            @endif
            @if (! empty($party['phone']))
                <p class="value">{{ $party['phone'] }}</p>
            @endif
        </div>
    @endforeach
</section>

<table>
    <thead>
        <tr>
            <th class="right">#</th>
            <th>{{ __('documents.sku') }}</th>
            <th>{{ __('documents.item') }}</th>
            <th>{{ __('documents.batch_expiry') }}</th>
            <th class="right">{{ __('documents.challan.quantity_sent') }}</th>
            @if ($received)
                <th class="right">{{ __('documents.challan.received_column') }}</th>
                <th class="right">{{ __('documents.challan.damaged') }}</th>
                <th>{{ __('documents.challan.remarks') }}</th>
            @endif
        </tr>
    </thead>
    <tbody>
        @foreach ($lines as $i => $line)
            <tr>
                <td class="right">{{ $i + 1 }}</td>
                <td>{{ $line['sku'] }}</td>
                <td>{{ $line['name'] }}</td>
                <td>{{ $line['batch'] ?? '' }}@if ($line['expires_on'])<br><small>{{ __('documents.exp', ['date' => $line['expires_on']]) }}</small>@endif</td>
                <td class="right">{{ $line['quantity'] }} {{ $line['unit'] }}</td>
                @if ($received)
                    <td class="right">{{ $line['received'] ?? '' }}</td>
                    <td class="right">{{ $line['damaged'] }}</td>
                    <td>{{ $line['note'] }}</td>
                @endif
            </tr>
        @endforeach
    </tbody>
</table>

@if (! empty($transfer['note']))
    <div class="notes"><p class="label">{{ __('documents.note') }}</p>{{ $transfer['note'] }}</div>
@endif

<section class="signatures">
    <div>{{ __('documents.challan.dispatched_by') }} @if ($transfer['dispatched_by'])<br><small>{{ $transfer['dispatched_by'] }}</small>@endif</div>
    <div>{{ __('documents.received_by') }} @if ($transfer['received_by'])<br><small>{{ $transfer['received_by'] }}</small>@endif</div>
</section>
</body>
</html>
