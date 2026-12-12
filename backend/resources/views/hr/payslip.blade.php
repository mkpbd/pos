<!doctype html>
<html lang="{{ app()->getLocale() }}">
<head>
<meta charset="utf-8">
<title>{{ __('documents.payslip.title') }} {{ $line->employee_code }} {{ $run->period }}</title>
<style>
@include('documents.styles')
</style>
</head>
<body>
@include('documents.letterhead', ['title' => __('documents.payslip.title'), 'number' => $title.' — '.$month, 'meta' => [__('documents.payslip.run', ['number' => $run->number]), __('documents.branch_line', ['branch' => $branch])]])

<section class="parties">
    <div>
        <p class="label">{{ __('documents.payslip.employee') }}</p>
        <p class="value"><strong>{{ $line->employee_name }}</strong> ({{ $line->employee_code }})</p>
        @if ($line->designation)
            <p class="value">{{ $line->designation }}</p>
        @endif
    </div>
    <div>
        <p class="label">{{ __('documents.payslip.paid_by') }}</p>
        <p class="value">{{ \App\Modules\Shared\Infrastructure\Export\DocumentText::word('payment_method', $line->payment_method, (string) $line->payment_method) }}</p>
        @if ($line->bank_name)
            <p class="value">{{ $line->bank_name }}</p>
        @endif
        @if ($line->account_masked)
            <p class="value">{{ $line->account_masked }}</p>
        @endif
    </div>
    @if ($run->kind === 'salary')
        <div>
            <p class="label">{{ __('documents.payslip.attendance') }}</p>
            <p class="value">{{ __('documents.payslip.days', ['days' => $line->days_in_month, 'employed' => $line->employment_days]) }}</p>
            <p class="value">{{ __('documents.payslip.present', ['present' => ($line->attendance['present'] ?? 0) + ($line->attendance['late'] ?? 0), 'late' => $line->attendance['late'] ?? 0, 'half' => $line->attendance['half_day'] ?? 0, 'absent' => $line->attendance['absent'] ?? 0]) }}</p>
            <p class="value">{{ __('documents.payslip.leave', ['paid' => $line->attendance['leave_paid'] ?? '0', 'unpaid' => $line->attendance['leave_unpaid'] ?? '0', 'days' => $line->unpaid_days]) }}</p>
            <p class="value">{{ __('documents.payslip.overtime_hours', ['hours' => $line->overtime_hours]) }}</p>
        </div>
    @endif
</section>

<table>
    <thead>
        <tr><th>{{ __('documents.payslip.earnings') }}</th><th class="right">{{ __('documents.payslip.amount') }}</th><th>{{ __('documents.payslip.deductions') }}</th><th class="right">{{ __('documents.payslip.amount') }}</th></tr>
    </thead>
    @php
        $earnings = $run->kind === 'salary'
            ? [[__('documents.payslip.basic'), $line->basic], [__('documents.payslip.house_rent'), $line->house_rent], [__('documents.payslip.medical'), $line->medical], [__('documents.payslip.conveyance'), $line->conveyance], [__('documents.payslip.other_allowance'), $line->other_allowance]]
            : [[__('documents.payslip.festival_bonus'), $line->bonus]];
        if ($run->kind === 'salary' && $line->employment_days < $line->days_in_month) {
            $earnings[] = [__('documents.payslip.prorated', ['employed' => $line->employment_days, 'days' => $line->days_in_month]), $line->prorated_gross];
        }
        if ($nonZero($line->overtime_pay)) { $earnings[] = [__('documents.payslip.overtime'), $line->overtime_pay]; }
        if ($nonZero($line->commission)) { $earnings[] = [__('documents.payslip.commission', ['percent' => $line->commission_percent, 'sales' => $money($line->commission_sales)]), $line->commission]; }
        if ($nonZero($line->additions)) { $earnings[] = [__('documents.payslip.additions').($line->additions_note ? ': '.$line->additions_note : ''), $line->additions]; }
        $deductions = array_values(array_filter([
            [__('documents.payslip.absence', ['days' => $line->unpaid_days]), $line->absence_deduction],
            [__('documents.payslip.tds'), $line->tds],
            [__('documents.payslip.pf'), $line->pf_employee],
            [__('documents.payslip.advance'), $line->advance_recovery],
            [__('documents.payslip.other').($line->other_deductions_note ? ': '.$line->other_deductions_note : ''), $line->other_deductions],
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
    <tr><td>{{ __('documents.payslip.gross_earned') }}</td><td class="right">{{ $money($line->gross_earned) }}</td></tr>
    <tr><td>{{ __('documents.payslip.total_deductions') }}</td><td class="right">{{ $money($line->total_deductions) }}</td></tr>
    @if ($nonZero($line->rounding))
        <tr><td>{{ __('documents.payslip.rounding') }}</td><td class="right">{{ $money($line->rounding) }}</td></tr>
    @endif
    <tr class="grand"><td>{{ __('documents.payslip.net_pay') }}</td><td class="right">{{ $money($line->net_pay) }}</td></tr>
    <tr><td>{{ __('documents.payslip.paid') }}</td><td class="right">{{ $money($line->paid_amount) }}</td></tr>
</table>

<p class="notes">{{ __('documents.payslip.in_words', ['words' => $words]) }}</p>
@if ($nonZero($line->pf_employer))
    <p class="notes">{{ __('documents.payslip.employer_pf', ['amount' => $money($line->pf_employer)]) }}</p>
@endif

<section class="signatures">
    <div>{{ __('documents.payslip.employee') }}</div>
    <div>{{ __('documents.payslip.authorised_signature') }}</div>
</section>
</body>
</html>
