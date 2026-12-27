<?php

namespace App\Modules\CustomerAccounts;

use App\Modules\CustomerAccounts\Application\Contracts\GuestCartMerger;
use App\Modules\CustomerAccounts\Application\Services\NoGuestCart;
use App\Modules\CustomerAccounts\Infrastructure\AccountCustomerListFigures;
use App\Modules\CustomerAccounts\Infrastructure\Auth\StorefrontCustomerProvider;
use App\Modules\CustomerAccounts\Infrastructure\EloquentCustomerOnlineAccounts;
use App\Modules\CustomerAccounts\Infrastructure\MergeCustomerLogin;
use App\Modules\Customers\Application\Contracts\CustomerListFigures;
use App\Modules\Customers\Application\Contracts\CustomerMergeStep;
use App\Modules\Customers\Application\Contracts\CustomerOnlineAccounts;
use App\Modules\Shared\Domain\BangladeshMobile;
use App\Modules\Shared\Infrastructure\Providers\ModuleServiceProvider;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;

/**
 * Online store accounts of customers (ADR-002): the `customer` session guard, sign-up,
 * sign-in/out, e-mail verification, password reset, profile and password, the shopper's
 * address endpoints (addresses are kept by Customers) and the staff switch that disables
 * online sign-in.
 */
class CustomerAccountsServiceProvider extends ModuleServiceProvider
{
    public function register(): void
    {
        $this->app->bind(CustomerOnlineAccounts::class, EloquentCustomerOnlineAccounts::class);
        // CU1: shop / online / account / loyalty figures of the customer list.
        $this->app->tag([AccountCustomerListFigures::class], CustomerListFigures::TAG);
        // CU1c: merging duplicate customers.
        $this->app->tag([MergeCustomerLogin::class], CustomerMergeStep::TAG);
        // Replaced by the Cart module when it is installed.
        $this->app->bindIf(GuestCartMerger::class, NoGuestCart::class);
    }

    public function boot(): void
    {
        parent::boot();

        Auth::provider('storefront_customers', fn ($app, array $config) => new StorefrontCustomerProvider($app['hash'], $config['model']));

        // Same numbers as staff sign-in: per e-mail (BD1a: or mobile number) + IP and four times that per IP.
        RateLimiter::for('customer-auth', fn (Request $request) => [
            Limit::perMinute((int) config('pos.auth_rate_limit'))->by('customer-auth:'.self::authIdentity($request).'|'.$request->ip()),
            Limit::perMinute(4 * (int) config('pos.auth_rate_limit'))->by('customer-auth:'.$request->ip()),
        ]);
    }

    /**
     * Who a sign-in attempt is for: the e-mail address, else the (normalized) mobile number.
     */
    public static function authIdentity(Request $request): string
    {
        $email = mb_strtolower(trim((string) $request->input('email')));
        if ($email !== '') {
            return $email;
        }
        $phone = (string) $request->input('phone');

        return $phone === '' ? '' : 'phone:'.(BangladeshMobile::normalize($phone) ?? mb_substr($phone, 0, 30));
    }
}
