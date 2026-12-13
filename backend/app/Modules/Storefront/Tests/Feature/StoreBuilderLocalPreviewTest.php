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

    public function test_a_real_domain_never_gets_a_port(): void
    {
        $this->openStore('Berry Kids', 'berry.test');
        $scheme = parse_url((string) config('app.url'), PHP_URL_SCHEME) ?: 'https';

        $this->assertStringStartsWith("{$scheme}://berry.test/", $this->headerPreview(['X-Forwarded-Port' => '5180']));
    }
}
