<?php

namespace App\Modules\OnlineCatalog\Domain;

/**
 * SR1b: Banglish ↔ Bangla search. Bangla text is romanized letter by letter (পাঞ্জাবি →
 * "panjabi", শাড়ি → "shari"), then both sides are reduced to a loose sound key (sh → s,
 * ee → i, o → a, doubled letters once…), so "panjabi", "punjabi", "saree" and "sari" find the
 * Bangla names — and a Bangla query finds English names the same way.
 */
final class PhoneticSearch
{
    private const CONSONANTS = [
        'ক' => 'k', 'খ' => 'kh', 'গ' => 'g', 'ঘ' => 'gh', 'ঙ' => 'ng',
        'চ' => 'ch', 'ছ' => 'chh', 'জ' => 'j', 'ঝ' => 'jh', 'ঞ' => 'n',
        'ট' => 't', 'ঠ' => 'th', 'ড' => 'd', 'ঢ' => 'dh', 'ণ' => 'n',
        'ত' => 't', 'থ' => 'th', 'দ' => 'd', 'ধ' => 'dh', 'ন' => 'n',
        'প' => 'p', 'ফ' => 'f', 'ব' => 'b', 'ভ' => 'bh', 'ম' => 'm',
        'য' => 'j', 'র' => 'r', 'ল' => 'l', 'শ' => 'sh', 'ষ' => 'sh', 'স' => 's', 'হ' => 'h',
        "\u{09DC}" => 'r', "\u{09DD}" => 'rh', "\u{09DF}" => 'y', 'ৎ' => 't',
    ];

    private const VOWELS = [
        'অ' => 'o', 'আ' => 'a', 'ই' => 'i', 'ঈ' => 'i', 'উ' => 'u', 'ঊ' => 'u', 'ঋ' => 'ri',
        'এ' => 'e', 'ঐ' => 'oi', 'ও' => 'o', 'ঔ' => 'ou',
    ];

    private const SIGNS = [
        'া' => 'a', 'ি' => 'i', 'ী' => 'i', 'ু' => 'u', 'ূ' => 'u', 'ৃ' => 'ri',
        'ে' => 'e', 'ৈ' => 'oi', 'ো' => 'o', 'ৌ' => 'ou',
    ];

    private const DIGITS = ['০' => '0', '১' => '1', '২' => '2', '৩' => '3', '৪' => '4', '৫' => '5', '৬' => '6', '৭' => '7', '৮' => '8', '৯' => '9'];

    private const HASANTA = '্';

    /**
     * Bangla letters in Latin; other characters are kept. The inherent vowel is written "o"
     * except at the end of a word; য / ব after a hasanta (ya-, ba-phala) are silent.
     */
    public static function romanize(string $text): string
    {
        // ড় ঢ় য় may arrive as letter + nukta: use the single code points.
        $text = str_replace(["ড\u{09BC}", "ঢ\u{09BC}", "য\u{09BC}"], ["\u{09DC}", "\u{09DD}", "\u{09DF}"], $text);
        $out = '';
        $pending = false; // a consonant still waits for its inherent vowel
        $afterHasanta = false;
        foreach (preg_split('//u', $text, -1, PREG_SPLIT_NO_EMPTY) ?: [] as $char) {
            if (isset(self::CONSONANTS[$char])) {
                if ($afterHasanta && ($char === 'য' || $char === 'ব')) {
                    $afterHasanta = false;
                    $pending = true;

                    continue;
                }
                $out .= ($pending ? 'o' : '').self::CONSONANTS[$char];
                $pending = true;
            } elseif (isset(self::SIGNS[$char])) {
                $out .= self::SIGNS[$char];
                $pending = false;
            } elseif ($char === self::HASANTA) {
                $pending = false;
                $afterHasanta = true;

                continue;
            } elseif (isset(self::VOWELS[$char])) {
                $out .= ($pending ? 'o' : '').self::VOWELS[$char];
                $pending = false;
            } elseif ($char === 'ং') {
                $out .= ($pending ? 'o' : '').'ng';
                $pending = false;
            } elseif ($char === 'ঃ' || $char === 'ঁ' || $char === "\u{09BC}") {
                // visarga, chandrabindu, stray nukta: no sound of their own here
            } else {
                $out .= self::DIGITS[$char] ?? $char;
                $pending = false;
            }
            $afterHasanta = false;
        }

        return $out;
    }

    /**
     * The loose sound key of one word ("" when nothing is left).
     */
    public static function key(string $word): string
    {
        $s = (string) preg_replace('/[^a-z0-9]+/', '', mb_strtolower(self::romanize(mb_strtolower($word))));
        $s = strtr($s, ['ee' => 'i', 'oo' => 'u', 'ou' => 'u', 'aa' => 'a', 'ph' => 'f', 'x' => 'ks', 'q' => 'k', 'z' => 'j', 'v' => 'b', 'w' => 'o', 'y' => 'i']);
        $s = (string) preg_replace('/([bcdgjkprst])h/', '$1', $s);
        $s = str_replace('o', 'a', $s);

        return (string) preg_replace('/(.)\1+/', '$1', $s);
    }

    /**
     * Sound keys of the words of a text.
     *
     * @return list<string>
     */
    public static function keys(string $text): array
    {
        $words = preg_split('/[^\p{L}\p{N}\p{M}]+/u', $text, -1, PREG_SPLIT_NO_EMPTY) ?: [];

        return array_values(array_unique(array_filter(array_map(self::key(...), $words), fn (string $k) => $k !== '')));
    }

    /**
     * Whether a query word's key matches one of the name keys: the same, the start of one
     * (3+ letters, for suggestions while typing), or one letter off (two from 8 letters).
     *
     * @param  list<string>  $nameKeys
     */
    public static function matches(string $queryKey, array $nameKeys): bool
    {
        $length = strlen($queryKey);
        $allowed = $length >= 8 ? 2 : ($length >= 5 ? 1 : 0);
        foreach ($nameKeys as $nameKey) {
            if ($nameKey === $queryKey || ($length >= 3 && str_starts_with($nameKey, $queryKey))
                || ($allowed > 0 && levenshtein($queryKey, $nameKey) <= $allowed)) {
                return true;
            }
        }

        return false;
    }
}
