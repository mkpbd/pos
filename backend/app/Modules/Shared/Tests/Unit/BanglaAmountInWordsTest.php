<?php

namespace App\Modules\Shared\Tests\Unit;

use App\Modules\Shared\Domain\BanglaAmountInWords;
use InvalidArgumentException;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * BN4: a taka amount in Bangla words (লক্ষ / কোটি), NUMERIC strings in.
 */
class BanglaAmountInWordsTest extends TestCase
{
    /**
     * @return array<string, array{string, string}>
     */
    public static function amounts(): array
    {
        return [
            'zero' => ['0', 'শূন্য টাকা মাত্র'],
            'zero with decimals' => ['0.00', 'শূন্য টাকা মাত্র'],
            'one' => ['1', 'এক টাকা মাত্র'],
            'fifteen' => ['15.00', 'পনেরো টাকা মাত্র'],
            'ninety-nine' => ['99', 'নিরানব্বই টাকা মাত্র'],
            'hundred' => ['100', 'এক শত টাকা মাত্র'],
            'one lakh' => ['100000', 'এক লক্ষ টাকা মাত্র'],
            'one crore' => ['10000000.00', 'এক কোটি টাকা মাত্র'],
            'twelve crore' => ['123456789.50', 'বারো কোটি চৌত্রিশ লক্ষ ছাপ্পান্ন হাজার সাত শত ঊননব্বই টাকা পঞ্চাশ পয়সা মাত্র'],
            'payslip net' => ['13195.00', 'তেরো হাজার এক শত পঁচানব্বই টাকা মাত্র'],
            'poisha only' => ['0.05', 'শূন্য টাকা পাঁচ পয়সা মাত্র'],
            'one decimal' => ['10.5', 'দশ টাকা পঞ্চাশ পয়সা মাত্র'],
            'extra decimals cut' => ['2.999', 'দুই টাকা নিরানব্বই পয়সা মাত্র'],
            'crores past 99' => ['1200000000', 'এক শত বিশ কোটি টাকা মাত্র'],
            'leading zeros and spaces' => [' 0042 ', 'বিয়াল্লিশ টাকা মাত্র'],
            'negative' => ['-1500.25', 'ঋণাত্মক এক হাজার পাঁচ শত টাকা পঁচিশ পয়সা মাত্র'],
            'negative zero' => ['-0.00', 'শূন্য টাকা মাত্র'],
        ];
    }

    #[DataProvider('amounts')]
    public function test_amounts_in_bangla_words(string $amount, string $words): void
    {
        $this->assertSame($words, BanglaAmountInWords::taka($amount));
    }

    public function test_every_number_below_a_hundred_has_its_own_word(): void
    {
        $words = [];
        for ($i = 1; $i < 100; $i++) {
            $words[] = BanglaAmountInWords::taka((string) $i);
        }
        $this->assertCount(99, array_unique($words));
        $this->assertSame('একুশ টাকা মাত্র', BanglaAmountInWords::taka('21'));
        $this->assertSame('পঁচাত্তর টাকা মাত্র', BanglaAmountInWords::taka('75'));
    }

    /**
     * @return array<string, array{string}>
     */
    public static function invalid(): array
    {
        return [
            'empty' => [''],
            'text' => ['abc'],
            'exponent' => ['1e5'],
            'grouped' => ['1,000'],
            'two dots' => ['1.2.3'],
            'trailing dot' => ['5.'],
            'currency' => ['৳100'],
        ];
    }

    #[DataProvider('invalid')]
    public function test_invalid_amounts_are_refused(string $amount): void
    {
        $this->expectException(InvalidArgumentException::class);
        BanglaAmountInWords::taka($amount);
    }
}
