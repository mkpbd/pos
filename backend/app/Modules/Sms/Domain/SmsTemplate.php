<?php

namespace App\Modules\Sms\Domain;

/**
 * BD1a: order message templates. Placeholders {shop} {name} {order} {total} {link} {courier}
 * {tracking} {tracking_link} are replaced (a missing value by nothing, then double spaces are
 * collapsed); anything else in braces is left as typed.
 *
 * POS1d: `sale_receipt` — the digital receipt of a till sale ({shop} {name} {invoice} {total}
 * {link}), sent on demand by the cashier.
 *
 * R1: `due_reminder` — a customer's outstanding balance ({shop} {name} {due} {link}, CT1
 * {date}: the pay-by date), sent on demand from the customer page or on the scheduled reminder day.
 *
 * BD2b: `cart_reminder` — an abandoned-cart reminder to a signed-in shopper without an e-mail
 * address ({shop} {name} {link}: the store's cart page), sent once per cart by `cart:reminders`.
 */
final class SmsTemplate
{
    public const PLACEHOLDERS = ['shop', 'name', 'order', 'total', 'link', 'courier', 'tracking', 'tracking_link', 'invoice', 'due', 'product', 'batch', 'shop_phone', 'points', 'date', 'branch'];

    public const MAX_LENGTH = 480;

    /** Events switched on until the merchant changes them (payment confirmations are off). */
    public const ENABLED_BY_DEFAULT = ['order_placed' => true, 'order_confirmed' => false, 'order_shipped' => true, 'order_delivered' => true, 'order_cancelled' => true, 'sale_receipt' => true, 'due_reminder' => true, 'cart_reminder' => true, 'batch_recall' => true, 'birthday_points' => true, 'layaway_due' => true, 'order_ready' => true];

    /**
     * @param  array<string, string|int|float|null>  $vars
     */
    public static function render(string $template, array $vars): string
    {
        $text = preg_replace_callback('/\{([a-z_]+)\}/', function (array $m) use ($vars) {
            if (! in_array($m[1], self::PLACEHOLDERS, true)) {
                return $m[0];
            }
            $value = $vars[$m[1]] ?? null;

            return $value === null ? '' : trim((string) $value);
        }, $template) ?? $template;

        return trim((string) preg_replace('/ {2,}/', ' ', $text));
    }

    /**
     * The built-in templates per event, in English and Bangla.
     *
     * @return array<string, array{enabled: bool, en: string, bn: string}>
     */
    public static function defaults(): array
    {
        $texts = [
            'order_placed' => [
                'en' => '{shop}: Order {order} received. Total Tk {total}. Track: {link}',
                'bn' => '{shop}: আপনার অর্ডার {order} গৃহীত হয়েছে। মোট ৳{total}। ট্র্যাক: {link}',
            ],
            'order_confirmed' => [
                'en' => '{shop}: Payment for order {order} received. Thank you! {link}',
                'bn' => '{shop}: অর্ডার {order}-এর পেমেন্ট পাওয়া গেছে। ধন্যবাদ! {link}',
            ],
            'order_shipped' => [
                'en' => '{shop}: Order {order} handed to {courier}, tracking {tracking} {tracking_link}',
                'bn' => '{shop}: অর্ডার {order} {courier}-এর কাছে হস্তান্তর করা হয়েছে, ট্র্যাকিং {tracking} {tracking_link}',
            ],
            'order_delivered' => [
                'en' => '{shop}: Order {order} delivered. Thank you for shopping with us!',
                'bn' => '{shop}: অর্ডার {order} ডেলিভারি হয়েছে। আমাদের সাথে কেনাকাটার জন্য ধন্যবাদ!',
            ],
            'order_cancelled' => [
                'en' => '{shop}: Order {order} has been cancelled. {link}',
                'bn' => '{shop}: অর্ডার {order} বাতিল করা হয়েছে। {link}',
            ],
            'order_ready' => [
                'en' => '{shop}: Order {order} is ready for pickup at {branch}. {link}',
                'bn' => '{shop}: অর্ডার {order} {branch}-এ সংগ্রহের জন্য প্রস্তুত। {link}',
            ],
            'sale_receipt' => [
                'en' => '{shop}: Receipt {invoice}, total Tk {total}. Thank you for shopping with us! {link}',
                'bn' => '{shop}: রসিদ {invoice}, মোট ৳{total}। আমাদের সাথে কেনাকাটার জন্য ধন্যবাদ! {link}',
            ],
            'due_reminder' => [
                'en' => '{shop}: Dear {name}, your due balance is Tk {due}. Please pay at your earliest convenience. {link}',
                'bn' => '{shop}: প্রিয় {name}, আপনার বাকি ৳{due}। অনুগ্রহ করে শীঘ্রই পরিশোধ করুন। {link}',
            ],
            'cart_reminder' => [
                'en' => '{shop}: Hi {name}, you left something in your cart. Complete your order: {link}',
                'bn' => '{shop}: প্রিয় {name}, আপনার কার্টে কিছু পণ্য রয়ে গেছে। অর্ডার সম্পন্ন করুন: {link}',
            ],
            'birthday_points' => [
                'en' => '{shop}: Happy birthday, {name}! We have added {points} points to your account. Enjoy them on your next visit.',
                'bn' => '{shop}: শুভ জন্মদিন, {name}! আপনার অ্যাকাউন্টে {points} পয়েন্ট যোগ করা হয়েছে। পরের কেনাকাটায় ব্যবহার করুন।',
            ],
            'layaway_due' => [
                'en' => '{shop}: Dear {name}, Tk {due} is left to pay on layaway {order} by {date}. Please visit us to collect your items.',
                'bn' => '{shop}: প্রিয় {name}, লে-অ্যাওয়ে {order}-এ {date}-এর মধ্যে ৳{due} পরিশোধ বাকি। পণ্য নিতে আমাদের দোকানে আসুন।',
            ],
            'batch_recall' => [
                'en' => '{shop}: Important - {product}, batch {batch}, has been recalled. Please stop using it and bring it back for a refund or replacement. Call {shop_phone}',
                'bn' => '{shop}: জরুরি - {product}, ব্যাচ {batch}, প্রত্যাহার করা হয়েছে। অনুগ্রহ করে ব্যবহার বন্ধ করে ফেরত দিন, টাকা ফেরত বা বদলে দেওয়া হবে। যোগাযোগ: {shop_phone}',
            ],
        ];

        $defaults = [];
        foreach ($texts as $event => $text) {
            $defaults[$event] = ['enabled' => self::ENABLED_BY_DEFAULT[$event]] + $text;
        }

        return $defaults;
    }

    /**
     * The saved templates over the defaults (a missing event or key keeps its default).
     *
     * @param  array<string, mixed>|null  $saved
     * @return array<string, array{enabled: bool, en: string, bn: string}>
     */
    public static function effective(?array $saved): array
    {
        $templates = self::defaults();
        foreach ($templates as $event => $default) {
            $row = is_array($saved[$event] ?? null) ? $saved[$event] : [];
            if (array_key_exists('enabled', $row) && is_bool($row['enabled'])) {
                $templates[$event]['enabled'] = $row['enabled'];
            }
            foreach (['en', 'bn'] as $locale) {
                if (array_key_exists($locale, $row) && (is_string($row[$locale]) || $row[$locale] === null)) {
                    $templates[$event][$locale] = (string) $row[$locale];
                }
            }
        }

        return $templates;
    }

    /**
     * The template text of an event for a locale: Bangla for `bn` (an empty Bangla text falls
     * back to English), else English; an empty English text falls back to the default.
     *
     * @param  array{enabled: bool, en: string, bn: string}  $template
     */
    public static function textFor(string $event, array $template, string $locale): string
    {
        $en = trim($template['en']) !== '' ? $template['en'] : (self::defaults()[$event]['en'] ?? '');
        if ($locale === 'bn' && trim($template['bn']) !== '') {
            return $template['bn'];
        }

        return $en;
    }
}
