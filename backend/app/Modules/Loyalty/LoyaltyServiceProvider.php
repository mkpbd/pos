<?php

namespace App\Modules\Loyalty;

use App\Modules\Customers\Application\Contracts\CustomerListFigures;
use App\Modules\Customers\Application\Contracts\CustomerMergeStep;
use App\Modules\Customers\Application\Contracts\CustomerTimelineSource;
use App\Modules\Loyalty\Application\Contracts\LoyaltyBalances;
use App\Modules\Loyalty\Application\Services\EloquentLoyaltyBalances;
use App\Modules\Loyalty\Application\Services\EloquentLoyaltyProgram;
use App\Modules\Loyalty\Application\Services\EloquentOrderLoyalty;
use App\Modules\Loyalty\Infrastructure\Console\LoyaltyDailyCommand;
use App\Modules\Loyalty\Infrastructure\LoyaltyCustomerListFigures;
use App\Modules\Loyalty\Infrastructure\LoyaltyCustomerTimeline;
use App\Modules\Loyalty\Infrastructure\MergeCustomerPoints;
use App\Modules\Orders\Application\Contracts\OrderLoyalty;
use App\Modules\Sales\Application\Contracts\LoyaltyProgram;
use App\Modules\Shared\Infrastructure\Providers\ModuleServiceProvider;

/**
 * Customer loyalty points: earned on sales, redeemed as a way to pay, reversed with
 * cancellations and returns. Plugs into Sales through Sales' LoyaltyProgram contract.
 */
class LoyaltyServiceProvider extends ModuleServiceProvider
{
    public function register(): void
    {
        $this->app->bind(LoyaltyProgram::class, EloquentLoyaltyProgram::class);
        // Phase 8: balances for the AI customer insights.
        $this->app->bind(LoyaltyBalances::class, EloquentLoyaltyBalances::class);
        // CU1: shop / online / account / loyalty figures of the customer list.
        $this->app->tag([LoyaltyCustomerListFigures::class], CustomerListFigures::TAG);
        $this->app->tag([LoyaltyCustomerTimeline::class], CustomerTimelineSource::TAG);
        // CU1c: merging duplicate customers.
        $this->app->tag([MergeCustomerPoints::class], CustomerMergeStep::TAG);
        // LOY2: points on delivered web orders.
        $this->app->bind(OrderLoyalty::class, EloquentOrderLoyalty::class);
    }

    public function boot(): void
    {
        parent::boot();

        if ($this->app->runningInConsole()) {
            $this->commands([LoyaltyDailyCommand::class]);
        }
    }

    protected function permissions(): array
    {
        return [
            'loyalty.view' => 'View the loyalty program and customer point balances',
            'loyalty.manage' => 'Configure the loyalty program and adjust customer points',
        ];
    }
}
