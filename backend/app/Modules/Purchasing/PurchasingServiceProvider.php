<?php

namespace App\Modules\Purchasing;

use App\Modules\Products\Application\Contracts\LabelSources;
use App\Modules\Products\Application\Contracts\ProductPurgeStep;
use App\Modules\Purchasing\Application\Queries\AppliedOpeningBalances;
use App\Modules\Purchasing\Application\Queries\PurchaseLabelSources;
use App\Modules\Purchasing\Infrastructure\Console\SendOverduePurchaseOrdersCommand;
use App\Modules\Purchasing\Infrastructure\Console\SendReorderNotificationsCommand;
use App\Modules\Purchasing\Infrastructure\Console\SendRfqRemindersCommand;
use App\Modules\Purchasing\Infrastructure\Console\SendSupplierBillsDueCommand;
use App\Modules\Purchasing\Infrastructure\Models\GoodsReceipt;
use App\Modules\Purchasing\Infrastructure\Models\LandedCostVoucher;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseOrder;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseRequisition;
use App\Modules\Purchasing\Infrastructure\Models\Rfq;
use App\Modules\Purchasing\Infrastructure\Models\SupplierAllocation;
use App\Modules\Purchasing\Infrastructure\Models\SupplierPayment;
use App\Modules\Purchasing\Infrastructure\Models\SupplierRefund;
use App\Modules\Purchasing\Infrastructure\Purge\PurgeSupplierCatalog;
use App\Modules\Shared\Infrastructure\Providers\ModuleServiceProvider;
use App\Modules\Suppliers\Application\Contracts\OpeningBalanceUsage;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Route;

/**
 * Purchase orders, goods receipts (supplier invoices), purchase returns, supplier payments
 * and supplier balances; the supplier catalog, reorder suggestions and the daily reorder
 * notification (`purchasing:reorder-notifications`, SC1); purchase requisitions with
 * amount-based approval, purchase order approval, RFQs with supplier quotes and awards, and
 * the daily quotes-overdue reminder (`purchasing:rfq-reminders`, SC2); landed costs on receipts
 * and landed cost vouchers, and the supplier performance read model (SC3); supplier payments and
 * refunds through the payments ledger / cash drawer, with voids (ST1).
 */
class PurchasingServiceProvider extends ModuleServiceProvider
{
    public function register(): void
    {
        // ST1: goods receipt / purchase order lines for printing labels (contract declared by Products).
        $this->app->bind(LabelSources::class, PurchaseLabelSources::class);
        // PD1: deleting a product for good.
        $this->app->tag([PurgeSupplierCatalog::class], ProductPurgeStep::TAG);
        $this->app->bind(OpeningBalanceUsage::class, AppliedOpeningBalances::class);
    }

    public function boot(): void
    {
        Route::model('order', PurchaseOrder::class);
        Route::model('receipt', GoodsReceipt::class);
        Route::model('requisition', PurchaseRequisition::class);
        Route::model('rfq', Rfq::class);
        Route::model('landedCostVoucher', LandedCostVoucher::class);
        Route::model('supplierPayment', SupplierPayment::class);
        Route::model('supplierRefund', SupplierRefund::class);
        Route::model('supplierAllocation', SupplierAllocation::class);

        parent::boot();

        // H2a: e-mails to suppliers take any address and a free-text message — per user, not just the API limit.
        RateLimiter::for('supplier-email', fn (Request $request) => Limit::perMinute(10)->by('supplier-email:'.($request->user()?->getAuthIdentifier() ?: $request->ip())));

        if ($this->app->runningInConsole()) {
            $this->commands([SendReorderNotificationsCommand::class, SendRfqRemindersCommand::class, SendSupplierBillsDueCommand::class, SendOverduePurchaseOrdersCommand::class]);
        }
    }

    protected function permissions(): array
    {
        return [
            'purchases.view' => 'View purchase orders, receipts, returns, supplier payments and balances',
            'purchases.manage' => 'Create, edit, place and cancel purchase orders; convert requisitions; run RFQs',
            'purchases.receive' => 'Receive goods and record supplier invoices',
            'purchases.return' => 'Return goods to suppliers',
            'purchases.pay' => 'Record and void payments to suppliers and refunds from them',
            // SC2: requisitions and approval limits.
            'purchases.request' => 'Raise, edit and submit own purchase requisitions',
            'purchases.approve' => 'Approve requisitions and purchase orders up to the manager limit',
            'purchases.approve_high' => 'Approve requisitions and purchase orders above the manager limit',
            'purchases.settings' => 'Change purchase approval limits and demand events',
            // SC3: landed costs billed after the goods (freight, duty…).
            'purchases.landed_cost' => 'Create, edit, delete and post landed cost vouchers',
            // SC5: the quality check of deliveries awaiting inspection.
            'purchases.inspect' => 'Inspect delivered goods: accept or reject them before they are added to stock',
        ];
    }
}
