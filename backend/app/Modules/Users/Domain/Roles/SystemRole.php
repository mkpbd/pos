<?php

namespace App\Modules\Users\Domain\Roles;

/**
 * Built-in roles provisioned for every organization. Their permission sets are
 * expressed as patterns over the permission catalog, so permissions added by later
 * modules are picked up on the next `pos:permissions:sync`. System roles cannot be
 * edited or deleted; organizations create custom roles for anything else.
 */
enum SystemRole: string
{
    case OrganizationAdmin = 'organization_admin';
    case BranchManager = 'branch_manager';
    case Cashier = 'cashier';
    case InventoryManager = 'inventory_manager';
    case Accountant = 'accountant';
    case OnlineStoreManager = 'online_store_manager';

    public function label(): string
    {
        return match ($this) {
            self::OrganizationAdmin => 'Organization Admin',
            self::BranchManager => 'Branch Manager',
            self::Cashier => 'Cashier',
            self::InventoryManager => 'Inventory Manager',
            self::Accountant => 'Accountant',
            self::OnlineStoreManager => 'Online Store Manager',
        };
    }

    public function description(): string
    {
        return match ($this) {
            self::OrganizationAdmin => 'Full access to every module and branch of the organization.',
            self::BranchManager => 'Runs day-to-day operations of assigned branches.',
            self::Cashier => 'Operates the POS terminal and serves customers.',
            self::InventoryManager => 'Manages products, stock and purchasing.',
            self::Accountant => 'Manages payments and expenses, reads financial reports.',
            self::OnlineStoreManager => 'Runs the online store: storefront, content, online catalog, web orders.',
        };
    }

    /**
     * @return list<string>
     */
    public function permissionPatterns(): array
    {
        return match ($this) {
            self::OrganizationAdmin => ['*'],
            self::BranchManager => [
                'organization.view', 'branches.view', 'users.view', 'roles.view',
                'products.*', 'categories.*', 'brands.*', 'units.*', 'customers.*', 'suppliers.*',
                // SC2: approves requisitions / orders up to the manager limit; above it and the
                // approval limits themselves stay with the Organization Admin.
                'inventory.*', 'purchases.view', 'purchases.manage', 'purchases.receive', 'purchases.return', 'purchases.pay',
                'purchases.request', 'purchases.approve', 'purchases.landed_cost', 'pos.*', 'sales.*', 'returns.*',
                // SC5: inspects deliveries awaiting the quality check.
                'purchases.inspect',
                'payments.*', 'cash_registers.*', 'expenses.*', 'loyalty.view', 'reports.*',
                // Phase 7: reports.* = reports.view + reports.financial.
                'dashboard.view',
                // Phase 8: the AI assistant and insights; AI settings / budget (ai.manage) stay with the
                // Organization Admin (this role held the undefined `ai.*` before Phase 8).
                'ai.ask', 'ai.insights',
                // BD1a: the SMS message log (order messages to customers).
                'sms.view',
                // POS1b: store credit and gift cards / vouchers.
                'store_credit.*', 'gift_cards.*',
                // ACC1: reads the books (chart of accounts, journals, ledgers, accounting reports).
                'accounting.view',
                // HR1: staff list, the attendance sheet of their branches and leave approvals (no salaries).
                'hr.view', 'attendance.view', 'attendance.manage', 'leave.approve', 'leave.request',
            ],
            self::Cashier => [
                'branches.view', 'products.view', 'customers.view', 'customers.create',
                // POS1a: sells at the till; setting up till devices (pos.terminals.manage) stays with managers.
                'pos.sell', 'sales.view', 'cash_registers.operate', 'returns.view', 'returns.create', 'payments.collect',
                // SC2: branch staff raise purchase requisitions (their own).
                'purchases.request',
                // Phase 7: the dashboard of their branch (no cost, so no profit figures).
                'dashboard.view',
                // POS1b: sees a customer's store credit (to pay with it); adjusting / paying it out stays with managers.
                'store_credit.view',
                // HR1: requests their own leave.
                'leave.request',
            ],
            self::InventoryManager => [
                'branches.view', 'products.*', 'categories.*', 'brands.*', 'units.*',
                // Phase 7: operational reports (cost columns via products.view_cost) and the dashboard.
                'suppliers.*', 'inventory.view', 'inventory.adjust', 'inventory.transfer', 'inventory.manage', 'inventory.stocktake', 'reports.view', 'dashboard.view',
                // SC9: assembles and breaks down kits.
                'inventory.assemble',
                // SC6: writes stock off; write-offs above the limit are approved by a Branch Manager / Organization Admin.
                // SC2: runs purchasing (requisitions → orders, RFQs) but does not approve.
                'purchases.view', 'purchases.manage', 'purchases.receive', 'purchases.return', 'purchases.pay', 'purchases.request',
                // SC3: books landed cost vouchers (freight / duty bills that arrive later).
                'purchases.landed_cost',
                // SC5: inspects deliveries awaiting the quality check.
                'purchases.inspect',
                // Phase 8: the AI assistant (its tools follow the role's permissions: no financial reports).
                'ai.ask',
                // HR1: requests their own leave.
                'leave.request',
            ],
            self::Accountant => [
                'organization.view', 'branches.view', 'products.view', 'products.view_cost', 'taxes.manage',
                'sales.view', 'purchases.view', 'purchases.pay', 'purchases.landed_cost', 'customers.view', 'suppliers.view',
                'payments.*', 'expenses.*', 'cash_registers.view', 'returns.view', 'reports.*', 'dashboard.view', 'audit.view',
                // E10a: couriers' COD remittances (and the web orders they settle); E10b: online refunds.
                'web_orders.view', 'web_orders.remit', 'web_orders.refund',
                // Phase 8: the AI assistant and insights.
                'ai.ask', 'ai.insights',
                // POS1b: store credit balances and gift cards (read only).
                'store_credit.view', 'gift_cards.view',
                // ACC1: keeps the books (chart of accounts, manual / opening journals, settings, re-post).
                'accounting.*',
                // HR1: requests their own leave.
                'leave.request',
                // HR2: sees salaries / payroll runs and pays them (preparing and approving stay with the admin).
                'payroll.view', 'payroll.pay',
            ],
            // Custom CSS and payment gateway credentials stay with the Organization Admin (ADR-016).
            self::OnlineStoreManager => [
                // B1: publishes store builder pages.
                'storefront.view', 'storefront.manage', 'storefront.publish', 'media.*', 'cms.*', 'online_catalog.*', 'attributes.manage',
                'promotions.*', 'shipping.*', 'web_orders.*', 'reviews.*',
                // LC1a: answers the store's live chats.
                'live_chat.*',
                // B8b: what visitors send with store builder forms.
                'forms.*',
                // P2a: campaigns, short links and their stats.
                'marketing.*',
                // P2b: Facebook & Instagram posts and product feeds.
                'social.*',
                // BD1a: sees the SMS message log; the gateway and its API key stay with the Organization Admin.
                'sms.view',
                'branches.view', 'products.view', 'inventory.view', 'customers.view',
                // HR1: requests their own leave.
                'leave.request',
            ],
        };
    }
}
