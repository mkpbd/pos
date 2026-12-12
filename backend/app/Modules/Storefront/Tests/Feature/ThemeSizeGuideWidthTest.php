<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Storefront\Domain\ThemeSchema;
use App\Modules\Storefront\Tests\Concerns\PublishesTheme;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * SG1: the theme's size guide pop-up width (`layout.size_guide_width`) — standard by default and
 * for older themes, one of SIZE_GUIDE_WIDTHS, saved to the draft, published, kept by presets.
 */
class ThemeSizeGuideWidthTest extends TestCase
{
    use InteractsWithTenancy, PublishesTheme, RefreshDatabase;

    public function test_it_defaults_to_standard_and_reads_unknown_values_as_standard(): void
    {
        $this->assertSame('standard', ThemeSchema::defaults()['layout']['size_guide_width']);
        $this->assertSame('standard', ThemeSchema::normalize(['layout' => ['container_width' => 1200]])['layout']['size_guide_width']);
        $this->assertSame('full', ThemeSchema::normalize(['layout' => ['size_guide_width' => 'full']])['layout']['size_guide_width']);
        $this->assertSame('standard', ThemeSchema::normalize(['layout' => ['size_guide_width' => 'huge']])['layout']['size_guide_width']);
    }

    public function test_it_is_validated_saved_published_and_kept_by_presets(): void
    {
        ['admin' => $admin] = $this->provisionTenant('Berry Kids');
        $this->actingAsUser($admin);
        $this->postJson('/api/v1/storefront/domains', ['host' => 'berry.test'])->assertCreated();
        $this->patchJson('/api/v1/storefront/settings', ['is_enabled' => true])->assertOk();

        $draft = $this->getJson('/api/v1/storefront/theme/draft')->assertOk()->json('data');
        $settings = $draft['settings'];
        $settings['layout']['size_guide_width'] = 'huge';
        $this->putJson('/api/v1/storefront/theme/draft', ['revision' => $draft['draft_revision'], 'settings' => $settings])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['settings.layout.size_guide_width'], 'error.details');

        $settings['layout']['size_guide_width'] = 'full';
        $this->putJson('/api/v1/storefront/theme/draft', ['revision' => $draft['draft_revision'], 'settings' => $settings])->assertOk()
            ->assertJsonPath('data.settings.layout.size_guide_width', 'full');
        $this->postJson('/api/v1/storefront/theme/presets/classic/apply')->assertOk()
            ->assertJsonPath('data.settings.layout.size_guide_width', 'full');
        $this->postJson('/api/v1/storefront/theme/publish')->assertOk();
        $this->app['auth']->forgetGuards();
        $this->getJson('http://berry.test/api/v1/store/bootstrap')->assertOk()->assertJsonPath('data.theme.layout.size_guide_width', 'full');
    }
}
