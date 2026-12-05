<?php

namespace App\Modules\Shared\Domain;

use InvalidArgumentException;

/**
 * BN4: a taka amount in Bangla words the Bangladeshi way (কোটি / লক্ষ / হাজার / শত), for printed
 * documents: "12345.50" → "বারো হাজার তিন শত পঁয়তাল্লিশ টাকা পঞ্চাশ পয়সা মাত্র". NUMERIC strings
 * only (never floats); poisha are the first two decimals, as in the English AmountInWords.
 */
final class BanglaAmountInWords
{
    /** 0–99: every number below a hundred has its own word in Bangla. */
    private const BELOW_100 = [
        'শূন্য', 'এক', 'দুই', 'তিন', 'চার', 'পাঁচ', 'ছয়', 'সাত', 'আট', 'নয়',
        'দশ', 'এগারো', 'বারো', 'তেরো', 'চৌদ্দ', 'পনেরো', 'ষোলো', 'সতেরো', 'আঠারো', 'উনিশ',
        'বিশ', 'একুশ', 'বাইশ', 'তেইশ', 'চব্বিশ', 'পঁচিশ', 'ছাব্বিশ', 'সাতাশ', 'আটাশ', 'ঊনত্রিশ',
        'ত্রিশ', 'একত্রিশ', 'বত্রিশ', 'তেত্রিশ', 'চৌত্রিশ', 'পঁয়ত্রিশ', 'ছত্রিশ', 'সাঁইত্রিশ', 'আটত্রিশ', 'ঊনচল্লিশ',
        'চল্লিশ', 'একচল্লিশ', 'বিয়াল্লিশ', 'তেতাল্লিশ', 'চুয়াল্লিশ', 'পঁয়তাল্লিশ', 'ছেচল্লিশ', 'সাতচল্লিশ', 'আটচল্লিশ', 'ঊনপঞ্চাশ',
        'পঞ্চাশ', 'একান্ন', 'বাহান্ন', 'তিপ্পান্ন', 'চুয়ান্ন', 'পঞ্চান্ন', 'ছাপ্পান্ন', 'সাতান্ন', 'আটান্ন', 'ঊনষাট',
        'ষাট', 'একষট্টি', 'বাষট্টি', 'তেষট্টি', 'চৌষট্টি', 'পঁয়ষট্টি', 'ছেষট্টি', 'সাতষট্টি', 'আটষট্টি', 'ঊনসত্তর',
        'সত্তর', 'একাত্তর', 'বাহাত্তর', 'তিয়াত্তর', 'চুয়াত্তর', 'পঁচাত্তর', 'ছিয়াত্তর', 'সাতাত্তর', 'আটাত্তর', 'ঊনআশি',
        'আশি', 'একাশি', 'বিরাশি', 'তিরাশি', 'চুরাশি', 'পঁচাশি', 'ছিয়াশি', 'সাতাশি', 'আটাশি', 'ঊননব্বই',
        'নব্বই', 'একানব্বই', 'বিরানব্বই', 'তিরানব্বই', 'চুরানব্বই', 'পঁচানব্বই', 'ছিয়ানব্বই', 'সাতানব্বই', 'আটানব্বই', 'নিরানব্বই',
    ];

    /**
     * @throws InvalidArgumentException when $amount is not a plain decimal string ("-12.50", "100")
     */
    public static function taka(string $amount): string
    {
        $amount = trim($amount);
        if (preg_match('/^(-?)(\d+)(?:\.(\d+))?$/', $amount, $m) !== 1) {
            throw new InvalidArgumentException('The amount must be a decimal number.');
        }
        $poisha = (int) substr(str_pad($m[3] ?? '', 2, '0'), 0, 2);
        $words = self::number($m[2]).' টাকা';
        if ($poisha > 0) {
            $words .= ' '.self::BELOW_100[$poisha].' পয়সা';
        }
        $negative = $m[1] === '-' && (ltrim($m[2], '0') !== '' || $poisha > 0);

        return ($negative ? 'ঋণাত্মক ' : '').$words.' মাত্র';
    }

    /** A whole number (digits) in words. */
    private static function number(string $digits): string
    {
        $digits = ltrim($digits, '0');
        if ($digits === '') {
            return self::BELOW_100[0];
        }
        $parts = [];
        // Crores may themselves run past 99 ("এক শত বিশ কোটি").
        if (strlen($digits) > 7) {
            $parts[] = self::number(substr($digits, 0, -7)).' কোটি';
            $digits = substr($digits, -7);
        }
        $n = (int) $digits;
        foreach ([[100000, 'লক্ষ'], [1000, 'হাজার'], [100, 'শত']] as [$unit, $name]) {
            if ($n >= $unit) {
                $parts[] = self::BELOW_100[intdiv($n, $unit)].' '.$name;
                $n %= $unit;
            }
        }
        if ($n > 0) {
            $parts[] = self::BELOW_100[$n];
        }

        return implode(' ', $parts);
    }
}
