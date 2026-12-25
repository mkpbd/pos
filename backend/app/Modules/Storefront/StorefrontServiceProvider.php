<?php

namespace App\Modules\Storefront;

use App\Modules\Cms\Application\Contracts\BlogReferences;
use App\Modules\Cms\Application\Contracts\PageDesigns;
use App\Modules\Cms\Application\Contracts\PageReferences;
use App\Modules\Marketing\Application\Contracts\LandingPages;
use App\Modules\Marketing\Application\Contracts\PageInsightDocuments;
use App\Modules\Media\Application\Contracts\MediaLibrary;
use App\Modules\Media\Application\Contracts\MediaReferences;
use App\Modules\OnlineCatalog\Application\Contracts\ProductPageZones;
use App\Modules\Orders\Application\Contracts\OrderForms;
use App\Modules\Orders\Application\Contracts\OrderPageAttribution;
use App\Modules\Shared\Application\Contracts\AppDesigns;
use App\Modules\Shared\Application\Contracts\DocumentLetterhead;
use App\Modules\Shared\Application\Contracts\StorefrontContentVersion;
use App\Modules\Shared\Application\Events\PublicAddressChanged;
use App\Modules\Shared\Application\Localization\LocaleContext;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Infrastructure\Providers\ModuleServiceProvider;
use App\Modules\Storefront\Application\Builder\AppPageDesigns;
use App\Modules\Storefront\Application\Builder\BuilderAccess;
use App\Modules\Storefront\Application\Builder\BuilderInsightDocuments;
use App\Modules\Storefront\Application\Builder\BuilderLandingPages;
use App\Modules\Storefront\Application\Builder\BuilderProductZones;
use App\Modules\Storefront\Application\Builder\PreviewLinkScope;
use App\Modules\Storefront\Application\Builder\PublishedOrderForms;
use App\Modules\Storefront\Application\Builder\Templates\BuilderTemplateLibrary;
use App\Modules\Storefront\Application\Contracts\StoreAssistantSettings;
use App\Modules\Storefront\Application\Events\FormSubmitted;
use App\Modules\Storefront\Application\Queries\AssistantSettingsReader;
use App\Modules\Storefront\Application\Queries\StorefrontConfig;
use App\Modules\Storefront\Application\Redirects\StorefrontRedirects;
use App\Modules\Storefront\Infrastructure\BuilderBlogReferences;
use App\Modules\Storefront\Infrastructure\BuilderMediaReferences;
use App\Modules\Storefront\Infrastructure\BuilderPageDesigns;
use App\Modules\Storefront\Infrastructure\Caching\CacheStorefrontContentVersion;
use App\Modules\Storefront\Infrastructure\Console\CheckLiveBuilderCommand;
use App\Modules\Storefront\Infrastructure\Console\PublishScheduledBuilderCommand;
use App\Modules\Storefront\Infrastructure\MenuBlogReferences;
use App\Modules\Storefront\Infrastructure\MenuPageReferences;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use App\Modules\Storefront\Infrastructure\Notifications\SendFormSubmissionNotifications;
use App\Modules\Storefront\Infrastructure\SectionBlogReferences;
use App\Modules\Storefront\Infrastructure\SectionMediaReferences;
use App\Modules\Storefront\Infrastructure\ThemeLogoLetterhead;
use App\Modules\Storefront\Infrastructure\ThemeMediaReferences;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Contracts\Auth\Access\Authorizable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\RateLimiter;

/**
 * The online storefront's configuration (settings, domains, theme, menus, banners,
 * homepage sections), host-based storefront resolution, the public bootstrap and
 * homepage API and the HTML shell.
 */
class StorefrontServiceProvider extends ModuleServiceProvider
{
    public function register(): void
    {
        // E12: storefront content version counters in the default cache store.
        // B22c: the document a phone preview link opens (one shared instance, set and cleared per
        // storefront request by ResolveStorefront); the content cache stands aside while it is open.
        $this->app->singleton(PreviewLinkScope::class);
        $this->app->bind(StorefrontContentVersion::class, fn ($app) => new CacheStorefrontContentVersion($app->make('cache.store'), $app->make(LocaleContext::class), $app->make(PreviewLinkScope::class)));
        $this->app->tag([ThemeMediaReferences::class, SectionMediaReferences::class, BuilderMediaReferences::class], MediaReferences::TAG);
        // X1: the theme logo heads exported PDFs.
        $this->app->extend(DocumentLetterhead::class, fn (DocumentLetterhead $inner, $app) => new ThemeLogoLetterhead(
            $inner, $app->make(StorefrontConfig::class), $app->make(MediaLibrary::class), $app->make(TenantContext::class),
        ));
        $this->app->tag([MenuPageReferences::class], PageReferences::TAG);
        // B4: content pages designed with the store builder (declared by Cms).
        $this->app->bind(PageDesigns::class, BuilderPageDesigns::class);
        // P1b: the product page's builder zones, resolved per product (declared by OnlineCatalog).
        $this->app->bind(ProductPageZones::class, BuilderProductZones::class);
        // B5: the built-in templates are files read once per process (the same for every organization).
        $this->app->singleton(BuilderTemplateLibrary::class);
        $this->app->tag([MenuBlogReferences::class, SectionBlogReferences::class, BuilderBlogReferences::class], BlogReferences::TAG);
        // P2a: landing page order forms (declared by Orders) and landing pages (declared by Marketing).
        $this->app->bind(OrderForms::class, PublishedOrderForms::class);
        $this->app->bind(LandingPages::class, BuilderLandingPages::class);
        // B15: pages for page insights (declared by Marketing) and order attribution (declared by Orders).
        $this->app->bind(PageInsightDocuments::class, BuilderInsightDocuments::class);
        $this->app->bind(OrderPageAttribution::class, BuilderInsightDocuments::class);
        // AI2b: the shopper assistant's store settings (for the AI module).
        $this->app->bind(StoreAssistantSettings::class, AssistantSettingsReader::class);
        // U1: which application pages have a published design (for the session bootstrap).
        $this->app->bind(AppDesigns::class, AppPageDesigns::class);
    }

    public function boot(): void
    {
        parent::boot();

        $this->loadViewsFrom(__DIR__.'/Presentation/Views', 'storefront');

        // U1: a builder document's permissions follow its kind (the store's, or an application page's).
        foreach (BuilderAccess::ACTIONS as $action) {
            Gate::define("builder.{$action}", fn (Authorizable $user, BuilderDocument|string|null $document = null) => BuilderAccess::allows($user, $action, $document));
        }

        // Public reads: generous per visitor IP (ADR-015).
        RateLimiter::for('storefront', fn (Request $request) => Limit::perMinute(300)->by($request->ip()));
        // Shopper writes (cart, wishlist, addresses, profile): per IP, and per signed-in customer.
        RateLimiter::for('storefront-write', fn (Request $request) => array_values(array_filter([
            Limit::perMinute(60)->by('ip:'.$request->ip()),
            ($customerId = Auth::guard('customer')->id()) === null ? null : Limit::perMinute(60)->by('customer:'.$customerId),
        ])));
        // B5: applying templates / starting from a demo imports photos into the media library.
        RateLimiter::for('builder-templates', fn (Request $request) => Limit::perMinute(30)->by('user:'.($request->user()?->getAuthIdentifier() ?? $request->ip())));
        // B9: the builder's AI writer, per staff member.
        RateLimiter::for('builder-ai', fn (Request $request) => Limit::perMinute(20)->by('builder-ai:'.($request->user()?->getAuthIdentifier() ?? $request->ip())));
        // B8b: builder form submissions per visitor (like the contact form; POS_FORM_RATE_LIMIT).
        RateLimiter::for('forms', fn (Request $request) => Limit::perHour(max(1, (int) config('pos.form_rate_limit', 10)))->by('forms:'.$request->ip()));

        // B8b: staff hear about form submissions (queued, after commit).
        Event::listen(FormSubmitted::class, SendFormSubmissionNotifications::class);
        // B16: automatic redirects when a page, post, product, category or brand gets a new address
        // (in the owner's transaction); a new landing page's address is live, so no redirect stays from it.
        Event::listen(PublicAddressChanged::class, [StorefrontRedirects::class, 'onAddressChanged']);
        BuilderDocument::created(fn (BuilderDocument $document) => $document->landingSlug() === null ? null
            : app(StorefrontRedirects::class)->addressChanged($document->organization_id, null, (string) $document->storePath()));

        // B11: "publish later" for builder pages and the theme (scheduled every minute in routes/console.php).
        if ($this->app->runningInConsole()) {
            $this->commands([PublishScheduledBuilderCommand::class, CheckLiveBuilderCommand::class]);
        }
    }

    protected function permissions(): array
    {
        return [
            'storefront.view' => 'View online store settings, theme, menus, banners and homepage; preview the storefront',
            'storefront.manage' => 'Change online store settings, domains, theme, menus, banners and homepage sections',
            'storefront.custom_css' => 'Edit the online store\'s custom CSS',
            // B1: making store builder pages live (editing their drafts is storefront.manage).
            'storefront.publish' => 'Publish store builder pages to the online store',
            // B4: custom HTML elements of the store builder (Organization Admin only by default).
            'storefront.custom_html' => 'Add and edit custom HTML in the store builder',
            // U1: the look of the application's own pages, for everyone in the organization.
            'app_design.manage' => 'Design the pages of this application (drafts of the pages one may open)',
            'app_design.publish' => 'Publish page designs of this application and reset pages to the original',
            // B8b: what visitors send with store builder forms.
            'forms.view' => 'View and export form submissions from the online store',
            'forms.manage' => 'Mark form submissions read or archived and delete them',
        ];
    }
}
