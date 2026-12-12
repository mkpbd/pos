<!doctype html>
<html lang="{{ app()->getLocale() }}">
<head>
<meta charset="utf-8">
<title>{{ __('documents.roster.title') }} — {{ $branch }}</title>
<style>
@include('documents.styles')
table { font-size: 8px; }
th.day, td.cell { text-align: center; padding: 3px 2px; }
th.off-day, td.off-day { background: #f1f5f9; }
td.cell .code { font-weight: bold; }
.legend { margin-top: 10px; font-size: 9px; }
.legend span { display: inline-block; margin-right: 14px; }
.swatch { display: inline-block; width: 8px; height: 8px; margin-right: 3px; border: 1px solid #94a3b8; }
.signatures { margin-top: 28px; font-size: 9px; }
.signatures span { display: inline-block; width: 30%; border-top: 1px solid #52606d; padding-top: 3px; margin-right: 3%; }
</style>
</head>
<body>
@include('documents.letterhead', ['title' => __('documents.roster.title'), 'number' => $period, 'meta' => [__('documents.branch_line', ['branch' => $branch])]])

<table>
    <thead>
        <tr>
            <th>{{ __('documents.roster.employee') }}</th>
            @foreach ($grid['days'] as $day)
                <th class="day {{ $day['day'] ? 'off-day' : '' }}">{{ $dayLabel($day['date']) }}<br>{{ $dateLabel($day['date']) }}</th>
            @endforeach
            <th class="right">{{ __('documents.roster.shifts') }}</th>
            <th class="right">{{ __('documents.roster.hours') }}</th>
        </tr>
    </thead>
    <tbody>
        @foreach ($grid['rows'] as $row)
            @php $cells = (array) $row['cells']; @endphp
            <tr>
                <td>{{ $row['employee']['name'] }} ({{ $row['employee']['code'] }})@if ($row['employee']['designation'])<br><span style="color:#52606d">{{ $row['employee']['designation'] }}</span>@endif</td>
                @foreach ($grid['days'] as $day)
                    @php
                        $cell = $cells[$day['date']] ?? null;
                        $employed = $row['employee']['joined_on'] <= $day['date'] && ($row['employee']['left_on'] === null || $row['employee']['left_on'] >= $day['date']);
                        $shift = $cell && $cell['kind'] === 'shift' ? ($shifts[$cell['shift_id']] ?? null) : null;
                    @endphp
                    <td class="cell {{ $day['day'] ? 'off-day' : '' }}">
                        @if (! $employed)
                            –
                        @elseif ($shift)
                            <span class="code">{{ $shift['code'] }}</span>
                        @elseif ($cell && $cell['kind'] === 'off')
                            {{ __('documents.roster.off') }}
                        @elseif ($day['day'] === 'holiday')
                            {{ __('documents.roster.holiday') }}
                        @elseif ($day['day'] === 'weekly_off')
                            {{ __('documents.roster.weekly_off') }}
                        @endif
                    </td>
                @endforeach
                <td class="right">{{ $row['totals']['shift_days'] }}</td>
                <td class="right">{{ $row['totals']['hours'] }}</td>
            </tr>
        @endforeach
    </tbody>
</table>

<p class="legend">
    @foreach ($grid['shifts'] as $shift)
        <span>@if ($shift['color'])<i class="swatch" style="background: {{ $shift['color'] }}"></i>@endif<strong>{{ $shift['code'] }}</strong> = {{ $shift['name'] }} {{ $shift['starts_at'] }}–{{ $shift['ends_at'] }}@if ($shift['crosses_midnight']) ({{ __('documents.roster.next_day') }})@endif</span>
    @endforeach
    <span>{{ __('documents.roster.off') }} = {{ __('documents.roster.day_off') }}</span>
    <span>{{ __('documents.roster.blank', ['start' => $grid['defaults']['work_starts_at'], 'hours' => $grid['defaults']['work_hours_per_day']]) }}</span>
</p>

<p class="signatures">
    <span>{{ __('documents.roster.prepared_by') }}</span>
    <span>{{ __('documents.roster.approved_by') }}</span>
</p>
</body>
</html>
