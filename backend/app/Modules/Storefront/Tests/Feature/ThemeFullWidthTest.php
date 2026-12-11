<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Storefront\Domain\ThemePresets;
use App\Modules\Storefront\Domain\ThemeSchema;
use App\Modules\Storefront\Infrastructure\Models\ThemeSettings;
use App\Modules\Storefront\Tests\Concerns\PublishesTheme;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * FW: the theme's "Full width" option (`layout.full_width`) — off by default and for older
 * themes, a boolean only, saved to the draft and published to the storefront bootstrap, kept
 * when a preset is applied, and per organization.
 */
class ThemeFullWidthTest extends TestCase
{
    use InteractsWithTenancy, PublishesTheme, RefreshDatabase;

    private const STORE = 'http://berry.test/api/v1/store';

    public function test_it_is_off_by_default_and_for_themes_saved_before_it(): void
    {
        $this->assertFalse(ThemeSchema::defaults()['layout']['full_width']);
        $this->assertFalse(ThemeSchema::normalize(['layout' => ['container_width' => 1200]])['layout']['full_width']);
        // Stored forms read as a real boolean.
        $this->assertTrue(ThemeSchema::normalize(['layout' => ['full_width' => '1']])['layout']['full_width']);
        $this->assertFalse(ThemeSchema::normalize(['layout' => ['full_width' => 'wide']])['layout']['full_width']);

        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $this->inTenant($org, fn () => ThemeSettings::query()->create(['settings' => ['layout' => ['container_width' => 1280, 'sticky_header' => true]]]));
        $this->actingAsUser($admin);
        $this->getJson('/api/v1/storefront/theme')->assertOk()->assertJsonPath('data.settings.layout.full_width', false);
        $this->getJson('/api/v1/storefront/theme/draft')->assertOk()->assertJsonPath('data.settings.layout.full_width', false);
    }

    public function test_only_a_boolean_is_accepted(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $this->actingAsUser($admin);
        $draft = $this->getJson('/api/v1/storefront/theme/draft')->assertOk()->json('data');

        foreach (['wide', 2, ['yes']] as $bad) {
            $settings = $draft['settings'];
            $settings['layout']['full_width'] = $bad;
            $this->putJson('/api/v1/storefront/theme/draft', ['revision' => $draft['draft_revision'], 'settings' => $settings])
                ->assertUnprocessable()
                ->assertJsonValidationErrors(['settings.layout.full_width'], 'error.details');
        }
        $this->getJson('/api/v1/storefront/theme/draft')->assertOk()->assertJsonPath('data.settings.layout.full_width', false);
    }

    public function test_it_is_saved_published_and_kept_by_presets(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant('Berry Kids');
        $this->actingAsUser($admin);
        $this->postJson('/api/v1/storefront/domains', ['host' => 'berry.test'])->assertCreated();
        $this->patchJson('/api/v1/storefront/settings', ['is_enabled' => true])->assertOk();

        // Saved to the draft: shoppers still get the live (boxed) store.
        $draft = $this->getJson('/api/v1/storefront/theme/draft')->assertOk()->json('data');
        $settings = $draft['settings'];
        $settings['layout']['full_width'] = true;
        $this->putJson('/api/v1/storefront/theme/draft', ['revision' => $draft['draft_revision'], 'settings' => $settings])->assertOk()
            ->assertJsonPath('data.settings.layout.full_width', true)
            ->assertJsonPath('data.settings.layout.container_width', 1170);
        $this->app['auth']->forgetGuards();
        $this->getJson(self::STORE.'/bootstrap')->assertOk()->assertJsonPath('data.theme.layout.full_width', false);

        // A preset replaces the look but keeps the owner's full width choice.
        $this->actingAsUser($admin);
        $this->postJson('/api/v1/storefront/theme/presets/classic/apply')->assertOk()
            ->assertJsonPath('data.settings.preset', 'classic')
            ->assertJsonPath('data.settings.layout.container_width', ThemePresets::theme('classic')['layout']['container_width'])
            ->assertJsonPath('data.settings.layout.full_width', true);
        $this->postJson('/api/v1/storefront/theme/publish')->assertOk();
        $this->app['auth']->forgetGuards();
        $this->getJson(self::STORE.'/bootstrap')->assertOk()->assertJsonPath('data.theme.layout.full_width', true);

        // Another organization's store is untouched.
        ['admin' => $other] = $this->provisionTenant('Other Shop');
        $this->actingAsUser($other);
        $this->getJson('/api/v1/storefront/theme')->assertOk()->assertJsonPath('data.settings.layout.full_width', false);
        $this->getJson('/api/v1/storefront/theme/draft')->assertOk()->assertJsonPath('data.settings.layout.full_width', false);

        // Turned off again.
        $this->actingAsUser($admin);
        $this->publishTheme(['layout' => ['full_width' => false]])->assertOk()->assertJsonPath('data.settings.layout.full_width', false);
        $this->assertFalse($this->inTenant($org, fn () => ThemeSettings::query()->firstOrFail()->settings['layout']['full_width']));
    }
}
