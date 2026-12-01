<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Payslip {{ $line->employee_code }} {{ $run->period }}</title>
<style>
@include('documents.styles')
</style>
</head>
<body>
@include('documents.letterhead', ['title' => 'Payslip', 'number' => $title.' — '.$month, 'meta' => ['Run: '.$run->number, 'Branch: '.$branch]])

<section class="parties">
    <div>
        <p class="label">Employee</p>
        <p class="value"><strong>{{ $line->employee_name }}</strong> ({{ $line->employee_code }})</p>
        @if ($line->designation)
            <p class="value">{{ $line->designation }}</p>
        @endif
    </div>
    <div>
        <p class="label">Paid by</p>
        <p class="value">{{ ['cash' => 'Cash', 'bank' => 'Bank', 'mobile' => 'Mobile wallet'][$line->payment_method] ?? $line->payment_method }}</p>
        @if ($line->bank_name)
            <p class="value">{{ $line->bank_name }}</p>
        @endif
        @if ($line->account_masked)
            <p class="value">{{ $line->account_masked }}</p>
        @endif
    </div>
    @if ($run->kind === 'salary')
        <div>
            <p class="label">Attendance</p>
            <p class="value">Days in month {{ $line->days_in_month }}, employed {{ $line->employment_days }}</p>
            <p class="value">Present {{ ($line->attendance['present'] ?? 0) + ($line->attendance['late'] ?? 0) }} (late {{ $line->attendance['late'] ?? 0 }}), half days {{ $line->attendance['half_day'] ?? 0 }}, absent {{ $line->attendance['absent'] ?? 0 }}</p>
            <p class="value">Leave {{ $line->attendance['leave_paid'] ?? '0' }} paid / {{ $line->attendance['leave_unpaid'] ?? '0' }} unpaid, unpaid days {{ $line->unpaid_days }}</p>
            <p class="value">Overtime {{ $line->overtime_hours }} h</p>
        </div>
    @endif
</section>

<table>
    <thead>
        <tr><th>Earnings</th><th class="right">Amount</th><th>Deductions</th><th class="right">Amount</th></tr>
    </thead>
    @php
        $earnings = $run->kind === 'salary'
            ? [['Basic', $line->basic], ['House rent', $line->house_rent], ['Medical', $line->medical], ['Conveyance', $line->conveyance], ['Other allowance', $line->other_allowance]]
            : [['Festival bonus', $line->bonus]];
        if ($run->kind === 'salary' && $line->employment_days < $line->days_in_month) {
            $earnings[] = ['Prorated gross ('.$line->employment_days.'/'.$line->days_in_month.' days)', $line->prorated_gross];
        }
        if ($nonZero($line->overtime_pay)) { $earnings[] = ['Overtime', $line->overtime_pay]; }
        if ($nonZero($line->additions)) { $earnings[] = ['Additions'.($line->additions_note ? ': '.$line->additions_note : ''), $line->additions]; }
        $deductions = array_values(array_filter([
            ['Absence ('.$line->unpaid_days.' unpaid days)', $line->absence_deduction],
            ['Tax deducted at source', $line->tds],
            ['Provident fund', $line->pf_employee],
            ['Advance recovery', $line->advance_recovery],
            ['Other'.($line->other_deductions_note ? ': '.$line->other_deductions_note : ''), $line->other_deductions],
        ], fn ($d) => $nonZero($d[1])));
        $rows = max(count($earnings), count($deductions));
    @endphp
    <tbody>
        @for ($i = 0; $i < $rows; $i++)
            <tr>
                <td>{{ $earnings[$i][0] ?? '' }}</td>
                <td class="right">{{ isset($earnings[$i]) ? $money($earnings[$i][1]) : '' }}</td>
                <td>{{ $deductions[$i][0] ?? '' }}</td>
                <td class="right">{{ isset($deductions[$i]) ? $money($deductions[$i][1]) : '' }}</td>
            </tr>
        @endfor
    </tbody>
</table>

<table class="totals">
    <tr><td>Gross earned</td><td class="right">{{ $money($line->gross_earned) }}</td></tr>
    <tr><td>Total deductions</td><td class="right">{{ $money($line->total_deductions) }}</td></tr>
    @if ($nonZero($line->rounding))
        <tr><td>Rounding</td><td class="right">{{ $money($line->rounding) }}</td></tr>
    @endif
    <tr class="grand"><td>Net pay</td><td class="right">{{ $money($line->net_pay) }}</td></tr>
    <tr><td>Paid</td><td class="right">{{ $money($line->paid_amount) }}</td></tr>
</table>

<p class="notes">In words: {{ $words }}</p>
@if ($nonZero($line->pf_employer))
    <p class="notes">Employer's provident fund contribution: {{ $money($line->pf_employer) }}</p>
@endif

<section class="signatures">
    <div>Employee</div>
    <div>Authorised signature</div>
</section>
</body>
</html>
