<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * "Preview" in the builder opens the store: a local store (`*.localhost`) is on the dev server
 * the admin came through (the Vite proxy forwards its port); a real domain never gets a port.
 */
class StoreBuilderLocalPreviewTest extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    private ?string $header = null;

    /** @param array<string, string> $headers */
    private function headerPreview(array $headers = []): string
    {
        $this->header ??= $this->postJson(self::DOCS, ['kind' => 'header', 'key' => 'header', 'title' => 'Header'])->assertCreated()->json('data.id');

        return (string) $this->getJson(self::DOCS."/{$this->header}", $headers)->assertOk()->json('data.preview_url');
    }

    public function test_a_local_store_is_previewed_on_the_dev_server_port(): void
    {
        $this->openStore('Demo Mart', 'shop.localhost');
        $scheme = parse_url((string) config('app.url'), PHP_URL_SCHEME) ?: 'https';

        $this->assertStringStartsWith("{$scheme}://shop.localhost:5180/", $this->headerPreview(['X-Forwarded-Port' => '5180']));
        $this->assertStringStartsWith("{$scheme}://shop.localhost/", $this->headerPreview());
        $this->assertStringStartsWith("{$scheme}://shop.localhost/", $this->headerPreview(['X-Forwarded-Port' => '443']));
        $this->assertStringStartsWith("{$scheme}://shop.localhost/", $this->headerPreview(['X-Forwarded-Port' => '51x0']));
    }

    public function test_staff_on_the_local_admin_preview_on_that_same_origin_with_their_session(): void
    {
        $this->openStore('Demo Mart', 'vegan.shop.localhost');
        $scheme = parse_url((string) config('app.url'), PHP_URL_SCHEME) ?: 'https';

        // The admin at localhost:5180 (local hosts show staff their own store): the same origin.
        $this->assertStringStartsWith("{$scheme}://localhost:5180/", $this->headerPreview(['X-Forwarded-Host' => 'localhost:5180', 'X-Forwarded-Port' => '5180']));
        $this->assertStringStartsWith("{$scheme}://127.0.0.1:5180/", $this->headerPreview(['X-Forwarded-Host' => '127.0.0.1:5180', 'X-Forwarded-Port' => '5180']));
        // The admin opened on the store's own host: that host.
        $this->assertStringStartsWith("{$scheme}://vegan.shop.localhost:5180/", $this->headerPreview(['X-Forwarded-Host' => 'vegan.shop.localhost:5180', 'X-Forwarded-Port' => '5180']));
    }

    public function test_a_real_domain_never_gets_a_port(): void
    {
        $this->openStore('Berry Kids', 'berry.test');
        $scheme = parse_url((string) config('app.url'), PHP_URL_SCHEME) ?: 'https';

        $this->assertStringStartsWith("{$scheme}://berry.test/", $this->headerPreview(['X-Forwarded-Port' => '5180']));
        $this->assertStringStartsWith("{$scheme}://berry.test/", $this->headerPreview(['X-Forwarded-Host' => 'localhost:5180', 'X-Forwarded-Port' => '5180']));
    }
}
