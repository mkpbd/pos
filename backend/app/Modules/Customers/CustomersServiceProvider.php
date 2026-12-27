<?php

namespace App\Modules\Customers;

use App\Modules\Customers\Application\Contracts\CustomerDirectory;
use App\Modules\Customers\Application\Contracts\CustomerMergeStep;
use App\Modules\Customers\Application\Contracts\CustomerOnlineAccounts;
use App\Modules\Customers\Application\Contracts\CustomerReviewStats;
use App\Modules\Customers\Application\Contracts\CustomerShoppingLists;
use App\Modules\Customers\Application\Contracts\CustomerStoreCredit;
use App\Modules\Customers\Application\Contracts\CustomerTimelineSource;
use App\Modules\Customers\Application\Contracts\CustomerWebOrders;
use App\Modules\Customers\Application\Imports\CustomersImport;
use App\Modules\Customers\Application\Services\MoveCustomerRows;
use App\Modules\Customers\Application\Services\NoOnlineAccounts;
use App\Modules\Customers\Application\Services\NoStoreCredit;
use App\Modules\Customers\Application\Services\NoWebActivity;
use App\Modules\Customers\Infrastructure\Console\SendDueRemindersCommand;
use App\Modules\Customers\Infrastructure\CustomerOwnTimeline;
use App\Modules\Customers\Infrastructure\CustomerSmsTimeline;
use App\Modules\Customers\Infrastructure\Directory\EloquentCustomerDirectory;
use App\Modules\Customers\Infrastructure\MergeCustomerAddresses;
use App\Modules\Imports\Application\Contracts\ImportHandler;
use App\Modules\Shared\Infrastructure\Providers\ModuleServiceProvider;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;

/**
 * Customers and customer groups. Balances, purchase history, statements and loyalty
 * points build on sales and payments (Phases 5–6).
 */
class CustomersServiceProvider extends ModuleServiceProvider
{
    public function register(): void
    {
        $this->app->bind(CustomerDirectory::class, EloquentCustomerDirectory::class);
        // Replaced by the CustomerAccounts module when it is installed.
        $this->app->bindIf(CustomerOnlineAccounts::class, NoOnlineAccounts::class);
        // E10b web activity: replaced by the Orders, Reviews and Cart modules when installed.
        $this->app->bindIf(CustomerWebOrders::class, NoWebActivity::class);
        $this->app->bindIf(CustomerReviewStats::class, NoWebActivity::class);
        $this->app->bindIf(CustomerShoppingLists::class, NoWebActivity::class);
        // POS1b: store credit balances, replaced by the StoredValue module when installed.
        $this->app->bindIf(CustomerStoreCredit::class, NoStoreCredit::class);
        // ST1: customer import (Imports module).
        $this->app->tag([CustomersImport::class], ImportHandler::TAG);
        // CU1b: notes, joining and text messages on the customer's timeline.
        $this->app->tag([CustomerOwnTimeline::class, CustomerSmsTimeline::class], CustomerTimelineSource::TAG);
        // CU1c: merging duplicate customers — every module with a customer key tags its step.
        $this->app->tag([MergeCustomerAddresses::class], CustomerMergeStep::TAG);
        MoveCustomerRows::register($this->app, 'customer_notes');
    }

    public function boot(): void
    {
        parent::boot();

        // R1: due reminders — sending costs SMS credit.
        RateLimiter::for('due-reminder', fn (Request $request) => Limit::perMinute(10)->by('due-reminder:'.($request->user()?->getAuthIdentifier() ?: $request->ip())));
        if ($this->app->runningInConsole()) {
            $this->commands([SendDueRemindersCommand::class]);
        }
    }

    protected function permissions(): array
    {
        return [
            'customers.view' => 'View customers and customer groups',
            'customers.create' => 'Register new customers (name and contact details)',
            'customers.manage' => 'Edit and archive customers, set groups, credit limits and opening balances, manage groups',
        ];
    }
}
