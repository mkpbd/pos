<?php

namespace App\Modules\Inventory;

use App\Modules\Customers\Application\Services\MoveCustomerRows;
use App\Modules\Imports\Application\Contracts\ImportHandler;
use App\Modules\Inventory\Application\Contracts\BatchDirectory;
use App\Modules\Inventory\Application\Contracts\PendingWriteOffs;
use App\Modules\Inventory\Application\Contracts\ReplenishmentData;
use App\Modules\Inventory\Application\Contracts\SerialRegister;
use App\Modules\Inventory\Application\Contracts\StockLedger;
use App\Modules\Inventory\Application\Contracts\StockLevels;
use App\Modules\Inventory\Application\Contracts\StockValuation;
use App\Modules\Inventory\Application\Events\StockFellBelowReorderLevel;
use App\Modules\Inventory\Application\Imports\OpeningStockImport;
use App\Modules\Inventory\Infrastructure\Console\SendExpiryAlertsCommand;
use App\Modules\Inventory\Infrastructure\Console\SendPendingWriteOffsCommand;
use App\Modules\Inventory\Infrastructure\Directory\EloquentBatchDirectory;
use App\Modules\Inventory\Infrastructure\Ledger\EloquentSerialRegister;
use App\Modules\Inventory\Infrastructure\Ledger\EloquentStockLedger;
use App\Modules\Inventory\Infrastructure\Ledger\EloquentStockLevels;
use App\Modules\Inventory\Infrastructure\Ledger\EloquentStockValuation;
use App\Modules\Inventory\Infrastructure\Models\Batch;
use App\Modules\Inventory\Infrastructure\Models\StockAdjustment;
use App\Modules\Inventory\Infrastructure\Models\StockAssembly;
use App\Modules\Inventory\Infrastructure\Models\StockReorderRule;
use App\Modules\Inventory\Infrastructure\Models\Stocktake;
use App\Modules\Inventory\Infrastructure\Models\StockTransfer;
use App\Modules\Inventory\Infrastructure\Notifications\NotifyLowStock;
use App\Modules\Inventory\Infrastructure\Products\InventoryVariantStock;
use App\Modules\Inventory\Infrastructure\Purge\PurgeVariantStockSettings;
use App\Modules\Inventory\Infrastructure\Queries\EloquentPendingWriteOffs;
use App\Modules\Inventory\Infrastructure\Replenishment\EloquentReplenishmentData;
use App\Modules\Products\Application\Contracts\ProductPurgeStep;
use App\Modules\Products\Application\Contracts\VariantStock;
use App\Modules\Shared\Infrastructure\Providers\ModuleServiceProvider;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Route;

/**
 * Stock levels, the stock ledger, batches/expiry, adjustments, transfers and valuation;
 * per-store reorder rules and replenishment settings (SC1, `ReplenishmentData`); stocktake
 * sessions (ST1).
 */
class InventoryServiceProvider extends ModuleServiceProvider
{
    public function register(): void
    {
        $this->app->bind(StockLedger::class, EloquentStockLedger::class);
        // PD1: deleting a product for good.
        $this->app->tag([PurgeVariantStockSettings::class], ProductPurgeStep::TAG);
        $this->app->bind(BatchDirectory::class, EloquentBatchDirectory::class);
        $this->app->bind(StockLevels::class, EloquentStockLevels::class);
        $this->app->bind(StockValuation::class, EloquentStockValuation::class);
        $this->app->bind(ReplenishmentData::class, EloquentReplenishmentData::class);
        // ST2d: the serial-number register (Purchasing and Sales call it too).
        $this->app->bind(SerialRegister::class, EloquentSerialRegister::class);
        // P1a: stock in the product variant grid (the contract is declared by Products).
        $this->app->bind(VariantStock::class, InventoryVariantStock::class);
        // ST1: opening stock import (Imports module).
        $this->app->tag([OpeningStockImport::class], ImportHandler::TAG);
        // SC6: write-offs waiting for approval (the Purchasing approvals inbox reads them).
        $this->app->bind(PendingWriteOffs::class, EloquentPendingWriteOffs::class);
        // CU1c: merging duplicate customers.
        MoveCustomerRows::register($this->app, 'batch_recall_notices');
    }

    public function boot(): void
    {
        Route::model('adjustment', StockAdjustment::class);
        Route::model('assembly', StockAssembly::class);
        Route::model('transfer', StockTransfer::class);
        Route::model('reorderRule', StockReorderRule::class);
        Route::model('stocktake', Stocktake::class);
        // SC6: batch trace and recalls.
        Route::model('batch', Batch::class);
        Event::listen(StockFellBelowReorderLevel::class, NotifyLowStock::class);

        parent::boot();

        if ($this->app->runningInConsole()) {
            // R1: the daily batch-expiry alert; SC6: the daily pending write-offs alert.
            $this->commands([SendExpiryAlertsCommand::class, SendPendingWriteOffsCommand::class]);
        }
    }

    protected function permissions(): array
    {
        return [
            'inventory.view' => 'View stock levels, batches, movements, adjustments and transfers',
            'inventory.adjust' => 'Post stock adjustments, including opening stock',
            'inventory.transfer' => 'Dispatch, receive and cancel stock transfers',
            'inventory.manage' => 'Manage per-store reorder rules and replenishment settings',
            // ST1: counting only; posting a stocktake needs inventory.adjust.
            'inventory.stocktake' => 'Count stock in stocktakes',
            // SC6: write-offs above the approval limit (never one's own).
            'inventory.approve_write_off' => 'Approve or reject write-offs above the approval limit',
            // SC6: recall a batch (block its sales, text its customers) and lift the recall.
            'inventory.recall' => 'Recall batches and lift recalls',
            // SC9: kit assemblies (components → kits) and break-downs (kits → components).
            'inventory.assemble' => 'Assemble and break down kits',
        ];
    }
}
