<?php

namespace App\Modules\Hr\Domain;

/**
 * A taka amount in English words the Bangladeshi way (crore / lakh), for payslips:
 * "12345.50" → "Taka twelve thousand three hundred forty-five and fifty poisha only".
 */
final class AmountInWords
{
    private const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
        'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];

    private const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

    public static function taka(string $amount): string
    {
        [$whole, $fraction] = array_pad(explode('.', ltrim($amount, '-')), 2, '0');
        $poisha = (int) substr(str_pad($fraction, 2, '0'), 0, 2);
        $words = 'Taka '.self::number($whole);
        if ($poisha > 0) {
            $words .= ' and '.self::below100($poisha).' poisha';
        }

        return $words.' only';
    }

    /** A whole number (digits) in words. */
    private static function number(string $digits): string
    {
        $digits = ltrim($digits, '0');
        if ($digits === '') {
            return 'zero';
        }
        $parts = [];
        // Crores may themselves run past 99 (e.g. "one hundred twenty crore").
        if (strlen($digits) > 7) {
            $parts[] = self::number(substr($digits, 0, -7)).' crore';
            $digits = substr($digits, -7);
        }
        $n = (int) $digits;
        foreach ([[100000, 'lakh'], [1000, 'thousand'], [100, 'hundred']] as [$unit, $name]) {
            if ($n >= $unit) {
                $parts[] = self::below100(intdiv($n, $unit)).' '.$name;
                $n %= $unit;
            }
        }
        if ($n > 0) {
            $parts[] = self::below100($n);
        }

        return implode(' ', $parts);
    }

    private static function below100(int $n): string
    {
        if ($n < 20) {
            return self::ONES[$n];
        }

        return self::TENS[intdiv($n, 10)].($n % 10 > 0 ? '-'.self::ONES[$n % 10] : '');
    }
}
