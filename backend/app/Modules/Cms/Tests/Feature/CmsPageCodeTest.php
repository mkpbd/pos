<?php

namespace App\Modules\Cms\Tests\Feature;

use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * RP CP1 / CP2: content pages written as HTML code (wider sanitizer, storefront.custom_html) and
 * the page's own CSS (storefront.custom_css, scoped by the store).
 */
class CmsPageCodeTest extends TestCase
{
    use InteractsWithTenancy, RefreshDatabase;

    private const CODE = '<section class="hero" id="top" role="region" aria-label="Welcome" style="padding:2rem;position:fixed">'
        .'<h1 onclick="steal()">Hello</h1><div class="cols"><article><p>One</p></article><aside>Two</aside></div>'
        .'<img src="/storage/media/a.png" alt="A" loading="lazy"><img src="https://tracker.test/p.gif" alt="">'
        .'<script>alert(1)</script><style>body{display:none}</style><iframe src="https://x.test"></iframe>'
        .'<form action="/x"><input name="q"></form><a href="javascript:alert(1)">x</a><div id="root">clash</div></section>';

    /**
     * @return array{organization: Organization, admin: User}
     */
    private function store(string $name, string $host): array
    {
        $tenant = $this->provisionTenant($name);
        $this->actingAsUser($tenant['admin']);
        $this->postJson('/api/v1/storefront/domains', ['host' => $host])->assertCreated();
        $this->patchJson('/api/v1/storefront/settings', ['site_name' => $name, 'is_enabled' => true])->assertOk();

        return $tenant;
    }

    private function asVisitor(): void
    {
        $this->app['auth']->forgetGuards();
    }

    public function test_html_mode_keeps_layout_markup_and_strips_anything_active(): void
    {
        $this->store('Berry Kids', 'berry.test');

        $page = $this->postJson('/api/v1/cms/pages', [
            'slug' => 'about', 'title' => 'About', 'status' => 'published', 'html_mode' => true, 'body_html' => self::CODE,
            'translations' => ['bn' => ['body_html' => '<section class="bn"><p>হ্যালো</p><script>x()</script></section>']],
        ])->assertCreated()->assertJsonPath('data.html_mode', true)->json('data');

        $body = $page['body_html'];
        $this->assertStringContainsString('<section class="hero" id="top" role="region" aria-label="Welcome" style="padding:2rem;">', $body);
        $this->assertStringContainsString('<h1>Hello</h1><div class="cols"><article><p>One</p></article><aside>Two</aside></div>', $body);
        $this->assertStringContainsString('<img src="/storage/media/a.png" alt="A" loading="lazy" />', $body);
        foreach (['tracker.test', '<script', 'alert', '<style', 'display:none', '<iframe', '<form', '<input', 'onclick', 'javascript:', 'position', 'id="root"'] as $gone) {
            $this->assertStringNotContainsString($gone, $body);
        }
        $this->assertSame('<section class="bn"><p>হ্যালো</p></section>', $page['translations']['bn']['body_html']);

        // The visual editor's narrow list is unchanged for other pages.
        $plain = $this->postJson('/api/v1/cms/pages', ['slug' => 'plain', 'title' => 'Plain', 'body_html' => '<section class="x"><p style="color:red">Hi</p></section>'])
            ->assertCreated()->assertJsonPath('data.html_mode', false)->json('data');
        $this->assertSame('<p>Hi</p>', $plain['body_html']);

        $this->asVisitor();
        $this->getJson('http://berry.test/api/v1/store/pages/about')->assertOk()
            ->assertJsonPath('data.html_mode', true)
            ->assertJsonPath('data.body_html', $body)
            ->assertJsonPath('data.custom_css', null);
    }

    public function test_switching_back_to_the_visual_editor_cleans_the_stored_bodies_narrowly(): void
    {
        $this->store('Berry Kids', 'berry.test');
        $id = $this->postJson('/api/v1/cms/pages', [
            'slug' => 'about', 'title' => 'About', 'html_mode' => true, 'body_html' => '<section class="a"><h2>Hi</h2></section>',
            'translations' => ['bn' => ['title' => 'সম্পর্কে', 'body_html' => '<div class="b"><p>হ্যালো</p></div>']],
        ])->assertCreated()->json('data.id');

        $this->patchJson("/api/v1/cms/pages/{$id}", ['html_mode' => false])->assertOk()
            ->assertJsonPath('data.html_mode', false)
            ->assertJsonPath('data.body_html', '<h2>Hi</h2>')
            ->assertJsonPath('data.translations.bn.body_html', '<p>হ্যালো</p>')
            ->assertJsonPath('data.translations.bn.title', 'সম্পর্কে');
    }

    public function test_html_mode_needs_custom_html_permission(): void
    {
        ['organization' => $org, 'admin' => $admin] = $this->store('Berry Kids', 'berry.test');
        $id = $this->postJson('/api/v1/cms/pages', [
            'slug' => 'about', 'title' => 'About', 'html_mode' => true, 'body_html' => '<section class="a"><p>Hi</p></section>',
            'translations' => ['bn' => ['body_html' => '<div class="b"><p>হ্যালো</p></div>']],
        ])->assertCreated()->json('data.id');
        $stored = DB::table('cms_pages')->where('id', $id)->value('body_html');

        // The online store manager has cms.* but not storefront.custom_html.
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::OnlineStoreManager));
        $this->postJson('/api/v1/cms/pages', ['slug' => 'new', 'title' => 'New', 'html_mode' => true])
            ->assertForbidden()->assertJsonPath('error.code', 'CUSTOM_HTML_FORBIDDEN');
        $this->assertDatabaseMissing('cms_pages', ['slug' => 'new']);
        $this->patchJson("/api/v1/cms/pages/{$id}", ['body_html' => '<section class="a"><p>Changed</p></section>'])
            ->assertForbidden()->assertJsonPath('error.code', 'CUSTOM_HTML_FORBIDDEN');
        $this->patchJson("/api/v1/cms/pages/{$id}", ['translations' => ['bn' => ['body_html' => '<p>বদল</p>']]])->assertForbidden();
        $this->patchJson("/api/v1/cms/pages/{$id}", ['html_mode' => false])->assertForbidden();
        $this->assertSame($stored, DB::table('cms_pages')->where('id', $id)->value('body_html'));

        // Everything else stays theirs, also sending the stored code back unchanged.
        $this->patchJson("/api/v1/cms/pages/{$id}", [
            'title' => 'About us', 'body_html' => $stored, 'html_mode' => true,
            'translations' => ['bn' => ['title' => 'সম্পর্কে', 'body_html' => '<div class="b"><p>হ্যালো</p></div>']],
        ])->assertOk()->assertJsonPath('data.title', 'About us')->assertJsonPath('data.body_html', $stored);
        // Visual pages are unaffected.
        $this->postJson('/api/v1/cms/pages', ['slug' => 'plain', 'title' => 'Plain', 'body_html' => '<p>Hi</p>'])->assertCreated();

        $this->actingAsUser($admin);
        $this->patchJson("/api/v1/cms/pages/{$id}", ['body_html' => '<section class="a"><p>Changed</p></section>'])->assertOk();
    }

    public function test_page_css_is_validated_permissioned_audited_and_public(): void
    {
        ['organization' => $org, 'admin' => $admin] = $this->store('Berry Kids', 'berry.test');
        $id = $this->postJson('/api/v1/cms/pages', ['slug' => 'about', 'title' => 'About', 'status' => 'published', 'custom_css' => '.hero { color: red; }'])
            ->assertCreated()->assertJsonPath('data.custom_css', '.hero { color: red; }')->assertJsonPath('data.has_custom_css', true)->json('data.id');

        foreach ([
            '</style><script>x()</script>',
            '@import "/storage/x.css";',
            '.a { background: url(https://tracker.test/p.gif) }',
            '.a { color: red } } header { display: none }',
            '/* { */ } header { display: none } .b {',
            '.a { color: red',
            '.a { content: "} }',
            str_repeat('a', 20001),
        ] as $bad) {
            $this->patchJson("/api/v1/cms/pages/{$id}", ['custom_css' => $bad])->assertUnprocessable()->assertJsonPath('error.code', 'CUSTOM_CSS_REJECTED');
        }
        $this->patchJson("/api/v1/cms/pages/{$id}", ['custom_css' => '.a { content: "}" } @media (max-width: 639px) { .hero { padding: 1rem } } /* } */'])->assertOk();
        $this->patchJson("/api/v1/cms/pages/{$id}", ['custom_css' => '.hero{color:blue}'])->assertOk();

        $audit = DB::table('audit_logs')->where('action', 'cms_page.updated')->where('subject_id', $id)->orderByDesc('created_at')->first();
        $this->assertNotNull($audit);
        $this->assertStringContainsString('css_hash', (string) $audit->new_values);
        $this->assertStringNotContainsString('blue', (string) $audit->new_values);

        $this->asVisitor();
        $this->getJson('http://berry.test/api/v1/store/pages/about')->assertJsonPath('data.custom_css', '.hero{color:blue}');

        // Without storefront.custom_css: not shown, not changeable; the rest of the page is.
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::OnlineStoreManager));
        $this->getJson("/api/v1/cms/pages/{$id}")->assertOk()->assertJsonMissingPath('data.custom_css')->assertJsonPath('data.has_custom_css', true);
        $this->patchJson("/api/v1/cms/pages/{$id}", ['custom_css' => '.x{}'])->assertForbidden()->assertJsonPath('error.code', 'CUSTOM_CSS_FORBIDDEN');
        $this->patchJson("/api/v1/cms/pages/{$id}", ['custom_css' => null])->assertForbidden();
        $this->patchJson("/api/v1/cms/pages/{$id}", ['title' => 'About us'])->assertOk();
        $this->assertSame('.hero{color:blue}', DB::table('cms_pages')->where('id', $id)->value('custom_css'));

        // Blank clears it.
        $this->actingAsUser($admin);
        $this->patchJson("/api/v1/cms/pages/{$id}", ['custom_css' => '  '])->assertOk()->assertJsonPath('data.custom_css', null)->assertJsonPath('data.has_custom_css', false);
    }

    public function test_code_and_css_stay_inside_the_organization(): void
    {
        $this->store('Berry Kids', 'berry.test');
        $berry = $this->postJson('/api/v1/cms/pages', [
            'slug' => 'about', 'title' => 'Berry', 'status' => 'published', 'html_mode' => true, 'body_html' => '<section class="berry"><p>B</p></section>', 'custom_css' => '.berry{color:red}',
        ])->assertCreated()->json('data.id');

        $this->store('Tiny Toes', 'tiny.test');
        $this->getJson("/api/v1/cms/pages/{$berry}")->assertNotFound();
        $this->patchJson("/api/v1/cms/pages/{$berry}", ['custom_css' => '.x{}', 'html_mode' => false])->assertNotFound();
        $this->postJson('/api/v1/cms/pages', ['slug' => 'about', 'title' => 'Tiny', 'status' => 'published'])->assertCreated()
            ->assertJsonPath('data.html_mode', false)->assertJsonPath('data.custom_css', null);

        $this->asVisitor();
        $this->getJson('http://tiny.test/api/v1/store/pages/about')->assertJsonPath('data.html_mode', false)->assertJsonPath('data.custom_css', null);
        $this->getJson('http://berry.test/api/v1/store/pages/about')->assertJsonPath('data.html_mode', true)->assertJsonPath('data.custom_css', '.berry{color:red}');
        $this->assertSame(['html_mode' => true, 'custom_css' => '.berry{color:red}'], (array) DB::table('cms_pages')->where('id', $berry)->first(['html_mode', 'custom_css']));
    }
}
