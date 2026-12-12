<!doctype html>
<html lang="{{ app()->getLocale() }}">
<head>
<meta charset="utf-8">
<title>{{ __('documents.sheet.title') }} {{ $run->number }}</title>
<style>
@include('documents.styles')
table { font-size: 8px; }
</style>
</head>
<body>
@include('documents.letterhead', ['title' => __('documents.sheet.title'), 'number' => $run->number, 'meta' => [$title.' — '.$month, __('documents.branch_line', ['branch' => $branch]), __('documents.status_line', ['status' => \App\Modules\Shared\Infrastructure\Export\DocumentText::word('payroll_status', $run->status, ucfirst($run->status))])]])

@php
    $bonus = $run->kind === 'bonus';
@endphp
<table>
    <thead>
        <tr>
            <th class="right">#</th>
            <th>{{ __('documents.sheet.employee') }}</th>
            @if (! $bonus)
                <th class="right">{{ __('documents.sheet.gross') }}</th>
                <th class="right">{{ __('documents.sheet.days') }}</th>
                <th class="right">{{ __('documents.sheet.unpaid_days') }}</th>
                <th class="right">{{ __('documents.sheet.absence') }}</th>
                <th class="right">{{ __('documents.sheet.overtime') }}</th>
                <th class="right">{{ __('documents.sheet.commission') }}</th>
            @else
                <th class="right">{{ __('documents.sheet.basic') }}</th>
                <th class="right">{{ __('documents.sheet.bonus') }}</th>
            @endif
            <th class="right">{{ __('documents.sheet.additions') }}</th>
            <th class="right">{{ __('documents.sheet.gross_earned') }}</th>
            <th class="right">{{ __('documents.sheet.tds') }}</th>
            @if (! $bonus)
                <th class="right">{{ __('documents.sheet.pf') }}</th>
                <th class="right">{{ __('documents.sheet.advance') }}</th>
            @endif
            <th class="right">{{ __('documents.sheet.other') }}</th>
            <th class="right">{{ __('documents.sheet.net_pay') }}</th>
            <th class="right">{{ __('documents.sheet.paid') }}</th>
            <th>{{ __('documents.sheet.paid_by') }}</th>
            <th>{{ __('documents.sheet.signature') }}</th>
        </tr>
    </thead>
    <tbody>
        @foreach ($lines as $i => $line)
            <tr>
                <td class="right">{{ $i + 1 }}</td>
                <td>{{ $line->employee_name }} ({{ $line->employee_code }})@if ($line->designation)<br><span style="color:#52606d">{{ $line->designation }}</span>@endif</td>
                @if (! $bonus)
                    <td class="right">{{ $money($line->structure_gross) }}</td>
                    <td class="right">{{ $line->employment_days }}/{{ $line->days_in_month }}</td>
                    <td class="right">{{ $line->unpaid_days }}</td>
                    <td class="right">{{ $money($line->absence_deduction) }}</td>
                    <td class="right">{{ $money($line->overtime_pay) }}</td>
                    <td class="right">{{ $money($line->commission) }}</td>
                @else
                    <td class="right">{{ $money($line->basic) }}</td>
                    <td class="right">{{ $money($line->bonus) }}</td>
                @endif
                <td class="right">{{ $money($line->additions) }}</td>
                <td class="right">{{ $money($line->gross_earned) }}</td>
                <td class="right">{{ $money($line->tds) }}</td>
                @if (! $bonus)
                    <td class="right">{{ $money($line->pf_employee) }}</td>
                    <td class="right">{{ $money($line->advance_recovery) }}</td>
                @endif
                <td class="right">{{ $money($line->other_deductions) }}</td>
                <td class="right"><strong>{{ $money($line->net_pay) }}</strong></td>
                <td class="right">{{ $money($line->paid_amount) }}</td>
                <td>{{ \App\Modules\Shared\Infrastructure\Export\DocumentText::word('payment_method_short', $line->payment_method, (string) $line->payment_method) }}@if ($line->account_masked) {{ $line->account_masked }}@endif</td>
                <td></td>
            </tr>
        @endforeach
        <tr>
            <td></td>
            <td><strong>{{ __('documents.sheet.total', ['count' => count($lines)]) }}</strong></td>
            @if (! $bonus)
                <td class="right">{{ $money($totals['structure_gross']) }}</td>
                <td></td>
                <td></td>
                <td class="right">{{ $money($totals['absence_deduction']) }}</td>
                <td class="right">{{ $money($totals['overtime_pay']) }}</td>
                <td class="right">{{ $money($totals['commission']) }}</td>
            @else
                <td class="right">{{ $money($totals['basic']) }}</td>
                <td class="right">{{ $money($totals['bonus']) }}</td>
            @endif
            <td class="right">{{ $money($totals['additions']) }}</td>
            <td class="right">{{ $money($totals['gross_earned']) }}</td>
            <td class="right">{{ $money($totals['tds']) }}</td>
            @if (! $bonus)
                <td class="right">{{ $money($totals['pf_employee']) }}</td>
                <td class="right">{{ $money($totals['advance_recovery']) }}</td>
            @endif
            <td class="right">{{ $money($totals['other_deductions']) }}</td>
            <td class="right"><strong>{{ $money($totals['net_pay']) }}</strong></td>
            <td class="right">{{ $money($totals['paid_amount']) }}</td>
            <td></td>
            <td></td>
        </tr>
    </tbody>
</table>

<section class="signatures">
    <div>{{ __('documents.prepared_by') }}</div>
    <div>{{ __('documents.sheet.approved_by') }}</div>
</section>
</body>
</html>
