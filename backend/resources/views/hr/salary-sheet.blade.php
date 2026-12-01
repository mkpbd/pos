<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Salary sheet {{ $run->number }}</title>
<style>
@include('documents.styles')
table { font-size: 8px; }
</style>
</head>
<body>
@include('documents.letterhead', ['title' => 'Salary sheet', 'number' => $run->number, 'meta' => [$title.' — '.$month, 'Branch: '.$branch, 'Status: '.ucfirst($run->status)]])

@php
    $bonus = $run->kind === 'bonus';
    $methods = ['cash' => 'Cash', 'bank' => 'Bank', 'mobile' => 'Mobile'];
@endphp
<table>
    <thead>
        <tr>
            <th class="right">#</th>
            <th>Employee</th>
            @if (! $bonus)
                <th class="right">Gross</th>
                <th class="right">Days</th>
                <th class="right">Unpaid days</th>
                <th class="right">Absence</th>
                <th class="right">Overtime</th>
            @else
                <th class="right">Basic</th>
                <th class="right">Bonus</th>
            @endif
            <th class="right">Additions</th>
            <th class="right">Gross earned</th>
            <th class="right">TDS</th>
            @if (! $bonus)
                <th class="right">PF</th>
                <th class="right">Advance</th>
            @endif
            <th class="right">Other</th>
            <th class="right">Net pay</th>
            <th class="right">Paid</th>
            <th>Paid by</th>
            <th>Signature</th>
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
                <td>{{ $methods[$line->payment_method] ?? $line->payment_method }}@if ($line->account_masked) {{ $line->account_masked }}@endif</td>
                <td></td>
            </tr>
        @endforeach
        <tr>
            <td></td>
            <td><strong>Total ({{ count($lines) }})</strong></td>
            @if (! $bonus)
                <td class="right">{{ $money($totals['structure_gross']) }}</td>
                <td></td>
                <td></td>
                <td class="right">{{ $money($totals['absence_deduction']) }}</td>
                <td class="right">{{ $money($totals['overtime_pay']) }}</td>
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
    <div>Prepared by</div>
    <div>Approved by</div>
</section>
</body>
</html>
