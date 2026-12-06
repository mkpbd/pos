<?php

namespace App\Modules\Storefront\Tests\Unit;

use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Storefront\Domain\CustomCssPolicy;
use App\Modules\Storefront\Domain\LinkTarget;
use App\Modules\Storefront\Domain\ThemeSchema;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class StorefrontRulesTest extends TestCase
{
    /**
     * @return array<string, array{string, bool}>
     */
    public static function links(): array
    {
        return [
            'site path' => ['/boys/shirts?size=2', true],
            'https' => ['https://blog.example.com/a', true],
            'http' => ['http://example.com', true],
            'protocol relative' => ['//evil.test', false],
            'javascript' => ['javascript:alert(1)', false],
            'javascript mixed case' => ['JaVaScRiPt:alert(1)', false],
            'data' => ['data:text/html,x', false],
            'mailto' => ['mailto:a@b.c', false],
            'backslash trick' => ['/\\evil.test', false],
            'whitespace' => ['/a b', false],
            'relative without slash' => ['boys', false],
            'empty' => ['', false],
        ];
    }

    #[DataProvider('links')]
    public function test_link_targets(string $link, bool $safe): void
    {
        $this->assertSame($safe, LinkTarget::isSafe($link));
    }

    /**
     * B24a: builder element links also call the shop or jump to a section of the page.
     *
     * @return array<string, array{string, bool, bool}> link, safe element link, safe elsewhere
     */
    public static function elementLinks(): array
    {
        return [
            'site path' => ['/shop', true, true],
            'https' => ['https://wa.me/8801712345678?text=Hello', true, true],
            'call' => ['tel:+8801712345678', true, false],
            'call local with dashes' => ['tel:01712-345678', true, false],
            'call with spaces' => ['tel:+880 1712 345678', true, false],
            'call with letters' => ['tel:CALL-NOW', false, false],
            'call too short' => ['tel:12', false, false],
            'call too long' => ['tel:+'.str_repeat('1', 21), false, false],
            'call upper case scheme' => ['TEL:+8801712345678', false, false],
            'call injection' => ['tel:+880;alert(1)', false, false],
            'anchor' => ['#order', true, false],
            'anchor with dashes' => ['#order-form-2', true, false],
            'anchor with spaces' => ['#order now', false, false],
            'anchor upper case' => ['#Order', false, false],
            'anchor starting with a digit' => ['#1st', false, false],
            'bare hash' => ['#', false, false],
            'javascript' => ['javascript:alert(1)', false, false],
            'protocol relative' => ['//evil.test', false, false],
            'mailto' => ['mailto:a@b.c', false, false],
        ];
    }

    #[DataProvider('elementLinks')]
    public function test_element_links(string $link, bool $element, bool $safe): void
    {
        $this->assertSame($element, LinkTarget::isSafeElementLink($link));
        $this->assertSame($safe, LinkTarget::isSafe($link));
    }

    public function test_custom_css_policy_allows_media_urls_only(): void
    {
        CustomCssPolicy::assertAllowed('.hero{background:url(/storage/media/a.png)} .b{background:url("/storage/b.webp")}');

        foreach (['.a{background:URL(https://x.test/a.png)}', '.a{background:url( //x.test/a.png )}', ".a{background:url('data:image/png;base64,AA')}", str_repeat('a', CustomCssPolicy::MAX_BYTES + 1)] as $css) {
            try {
                CustomCssPolicy::assertAllowed($css);
                $this->fail("Accepted: {$css}");
            } catch (BusinessRuleViolation $e) {
                $this->assertSame('CUSTOM_CSS_REJECTED', $e->errorCode);
            }
        }
    }

    public function test_theme_normalization_keeps_known_keys_and_fills_defaults(): void
    {
        $theme = ThemeSchema::normalize([
            'colors' => ['primary' => '#000000', 'bogus' => '#111111'],
            'footer' => ['social' => ['facebook' => 'https://f.test'], 'payment_logo_media_ids' => ['a', 'b']],
            'extra' => true,
        ]);

        $this->assertSame('#000000', $theme['colors']['primary']);
        $this->assertSame(ThemeSchema::defaults()['colors']['accent'], $theme['colors']['accent']);
        $this->assertArrayNotHasKey('bogus', $theme['colors']);
        $this->assertArrayNotHasKey('extra', $theme);
        $this->assertSame('https://f.test', $theme['footer']['social']['facebook']);
        $this->assertNull($theme['footer']['social']['instagram']);
        $this->assertSame(['a', 'b'], $theme['footer']['payment_logo_media_ids']);
        $this->assertSame(['a', 'b'], ThemeSchema::mediaIds($theme));
    }
}
