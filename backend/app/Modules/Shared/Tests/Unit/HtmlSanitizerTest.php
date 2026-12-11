<?php

namespace App\Modules\Shared\Tests\Unit;

use App\Modules\Shared\Application\Contracts\HtmlSanitizer;
use App\Modules\Shared\Infrastructure\Html\PurifierHtmlSanitizer;
use Tests\TestCase;

class HtmlSanitizerTest extends TestCase
{
    private function clean(string $html): string
    {
        return $this->app->make(HtmlSanitizer::class)->clean($html);
    }

    public function test_formatting_survives_and_active_content_does_not(): void
    {
        $this->assertSame(
            '<h2>Title</h2><p><strong>Bold</strong> <em>it</em> <u>u</u> <s>s</s></p><ul><li>One</li></ul><blockquote>Q</blockquote><hr /><table><tr><td>1</td></tr></table>',
            $this->clean('<h2>Title</h2><p><strong>Bold</strong> <em>it</em> <u>u</u> <s>s</s></p><ul><li>One</li></ul><blockquote>Q</blockquote><hr><table><tr><td>1</td></tr></table>'),
        );
        $this->assertSame('<p>Hi</p>', $this->clean('<p onclick="x()" style="color:red">Hi<script>alert(1)</script></p><iframe src="https://evil.test"></iframe><style>p{}</style>'));
        // h1 is reserved for the page title; its text stays.
        $this->assertSame('Title', $this->clean('<h1>Title</h1>'));
    }

    public function test_editor_tables_keep_cells_and_spans_but_lose_widths_and_styles(): void
    {
        // What the Tiptap table extension writes.
        $tiptap = '<table style="min-width: 75px"><colgroup><col style="min-width: 25px"><col style="min-width: 25px"></colgroup><tbody>'
            .'<tr><th colspan="1" rowspan="1"><p>Size</p></th><th colspan="1" rowspan="1"><p>Price</p></th></tr>'
            .'<tr><td colspan="2" rowspan="1" style="text-align: right" onclick="x()"><p>Ask us</p></td></tr></tbody></table>';

        $this->assertSame(
            '<table><tbody><tr><th colspan="1" rowspan="1"><p>Size</p></th><th colspan="1" rowspan="1"><p>Price</p></th></tr>'
            .'<tr><td colspan="2" rowspan="1"><p>Ask us</p></td></tr></tbody></table>',
            $this->clean($tiptap),
        );
        $this->assertSame(
            '<table><thead><tr><th>A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>',
            $this->clean('<table><thead><tr><th scope="col" width="90">A</th></tr></thead><tbody><tr><td class="x">1</td></tr></tbody></table>'),
        );
        // Spans must be plain positive numbers.
        $this->assertStringNotContainsString('colspan', $this->clean('<table><tr><td colspan="-2">1</td><td colspan="x">2</td></tr></table>'));
    }

    public function test_links_are_limited_to_safe_schemes_and_new_tabs_get_noopener(): void
    {
        $this->assertSame('<a>x</a>', $this->clean('<a href="javascript:alert(1)">x</a>'));
        $this->assertSame('<a>x</a>', $this->clean('<a href="data:text/html,hi">x</a>'));
        $this->assertSame('<a href="/pages/about">x</a>', $this->clean('<a href="/pages/about">x</a>'));
        $this->assertSame('<a href="mailto:hi@shop.test">x</a>', $this->clean('<a href="mailto:hi@shop.test">x</a>'));
        $this->assertSame('<a href="https://shop.test" target="_blank" rel="noreferrer noopener">x</a>', $this->clean('<a href="https://shop.test" target="_blank">x</a>'));
        $this->assertSame('<a href="https://shop.test">x</a>', $this->clean('<a href="https://shop.test" target="_top">x</a>'));
    }

    public function test_images_only_from_own_media_storage(): void
    {
        $this->assertSame('<img src="/storage/media/a.webp" alt="A" />', $this->clean('<img src="/storage/media/a.webp" alt="A" onerror="x()">'));
        $this->assertSame('', $this->clean('<img src="https://tracker.test/p.gif" alt="">'));
        $this->assertSame('', $this->clean('<img src="//tracker.test/p.gif" alt="">'));
        $this->assertSame('', $this->clean('<img src="/storage/../../.env" alt="">'));
        $this->assertSame('<figure><img src="/storage/x.png" alt="x" /><figcaption>Caption</figcaption></figure>', $this->clean('<figure><img src="/storage/x.png" alt="x"><figcaption>Caption</figcaption></figure>'));

        $cdn = new PurifierHtmlSanitizer(['https://cdn.shop.test/']);
        $this->assertSame('<img src="https://cdn.shop.test/m/a.webp" alt="" />', $cdn->clean('<img src="https://cdn.shop.test/m/a.webp" alt="">'));
        $this->assertSame('', $cdn->clean('<img src="https://cdn.shop.test.evil.test/a.webp" alt="">'));
    }
}
