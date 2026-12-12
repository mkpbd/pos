<?php

namespace App\Modules\OnlineCatalog\Tests\Unit;

use App\Modules\OnlineCatalog\Domain\PhoneticSearch;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/** SR1b: Banglish ↔ Bangla sound keys. */
class PhoneticSearchTest extends TestCase
{
    /**
     * @return array<string, array{string, string}>
     */
    public static function romanized(): array
    {
        return [
            'conjunct and word-end vowel' => ['পাঞ্জাবি', 'panjabi'],
            'ড় as letter + nukta' => ["শাড\u{09BC}ি", 'shari'],
            'ড় precomposed' => ["শা\u{09DC}ি", 'shari'],
            'inherent vowels' => ['কলম', 'kolom'],
            'silent ya-phala' => ['শ্যাম্পু', 'shampu'],
            'anusvara' => ['রং', 'rong'],
            'independent vowel' => ['ঈদের', 'ider'],
            'digits and Latin kept' => ['টি-শার্ট ২', 'ti-shart 2'],
        ];
    }

    #[DataProvider('romanized')]
    public function test_bangla_is_romanized_letter_by_letter(string $bangla, string $latin): void
    {
        $this->assertSame($latin, PhoneticSearch::romanize($bangla));
    }

    public function test_spellings_of_one_sound_share_a_key(): void
    {
        foreach ([['saree', 'শাড়ি'], ['sari', 'শাড়ি'], ['Panjabee', 'পাঞ্জাবি'], ['chaal', 'চাল'], ['shampoo', 'শ্যাম্পু'], ['kalam', 'কলম'], ['jutta', 'জুতা']] as [$latin, $bangla]) {
            $this->assertSame(PhoneticSearch::key($bangla), PhoneticSearch::key($latin), "{$latin} ~ {$bangla}");
        }
    }

    public function test_matching_allows_prefixes_and_a_letter_off_on_longer_words(): void
    {
        $keys = PhoneticSearch::keys('ঈদের পাঞ্জাবি');
        $this->assertSame(['ider', 'panjabi'], $keys);
        $this->assertTrue(PhoneticSearch::matches(PhoneticSearch::key('punjabi'), $keys), 'one letter off');
        $this->assertTrue(PhoneticSearch::matches(PhoneticSearch::key('panj'), $keys), 'start of a word');
        $this->assertFalse(PhoneticSearch::matches(PhoneticSearch::key('pa'), $keys), 'two letters are not a start');
        $this->assertFalse(PhoneticSearch::matches(PhoneticSearch::key('tel'), ['til']), 'short words must be exact');
        $this->assertFalse(PhoneticSearch::matches(PhoneticSearch::key('lungi'), $keys));
    }
}
