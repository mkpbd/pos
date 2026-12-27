<?php

namespace App\Modules\Layaways;

use App\Modules\Customers\Application\Services\MoveCustomerRows;
use App\Modules\Layaways\Infrastructure\Console\LayawayRemindersCommand;
use App\Modules\Shared\Infrastructure\Providers\ModuleServiceProvider;

/**
 * LAY1: layaways — goods set aside for a customer against a deposit, paid off and picked up
 * later (or cancelled, with the deposits refunded less a forfeit). The till creates one from
 * its cart (`pos.sell`); the pickup sale is an ordinary invoice paid partly by the deposits.
 */
class LayawaysServiceProvider extends ModuleServiceProvider
{
    public function register(): void
    {
        // CU1c: merging duplicate customers.
        MoveCustomerRows::register($this->app, 'layaways');
    }

    public function boot(): void
    {
        parent::boot();

        if ($this->app->runningInConsole()) {
            $this->commands([LayawayRemindersCommand::class]);
        }
    }
}
