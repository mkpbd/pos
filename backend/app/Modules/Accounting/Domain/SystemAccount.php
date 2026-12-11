<?php

namespace App\Modules\Accounting\Domain;

/**
 * ACC1: the system keys posting rules use to name accounts, and the default chart of
 * accounts (Bangladesh small retail) seeded per organization on first use.
 */
final class SystemAccount
{
    public const CASH = 'cash';

    public const CARD = 'card';

    public const MOBILE = 'mobile';

    /**
     * WAL1: the posting purposes of the mobile wallets. They have no system account: until the
     * shop maps one (Account mapping) a wallet's money posts to MOBILE.
     */
    public const MOBILE_BKASH = 'mobile_bkash';

    public const MOBILE_NAGAD = 'mobile_nagad';

    public const MOBILE_ROCKET = 'mobile_rocket';

    public const MOBILE_UPAY = 'mobile_upay';

    /** @var array<string, string> wallet purpose => the purpose it posts to when not mapped */
    public const FALLBACKS = [
        self::MOBILE_BKASH => self::MOBILE,
        self::MOBILE_NAGAD => self::MOBILE,
        self::MOBILE_ROCKET => self::MOBILE,
        self::MOBILE_UPAY => self::MOBILE,
    ];

    public const BANK = 'bank';

    public const CASH_TRANSFERS = 'cash_transfers';

    public const COURIER_RECEIVABLES = 'courier_receivables';

    public const EXCHANGE_CLEARING = 'exchange_clearing';

    public const RECEIVABLES = 'receivables';

    public const INVENTORY = 'inventory';

    public const VAT_INPUT = 'vat_input';

    public const SUSPENSE = 'suspense';

    public const PAYABLES = 'payables';

    public const VAT_OUTPUT = 'vat_output';

    public const STORE_CREDIT = 'store_credit';

    public const GIFT_CARDS = 'gift_cards';

    public const CAPITAL = 'capital';

    public const OPENING_EQUITY = 'opening_equity';

    public const RETAINED_EARNINGS = 'retained_earnings';

    public const SALES = 'sales';

    public const SALES_RETURNS = 'sales_returns';

    public const DELIVERY_INCOME = 'delivery_income';

    public const OTHER_INCOME = 'other_income';

    public const COGS = 'cogs';

    public const INVENTORY_ADJUSTMENTS = 'inventory_adjustments';

    public const EXPENSES = 'expenses';

    public const COURIER_CHARGES = 'courier_charges';

    public const PROMOTIONAL_VOUCHERS = 'promotional_vouchers';

    public const CASH_OVER_SHORT = 'cash_over_short';

    /** TM1: cash rounding differences at the till. */
    public const ROUNDING = 'rounding';

    // HR2 payroll.
    public const EMPLOYEE_ADVANCES = 'employee_advances';

    public const SALARIES_PAYABLE = 'salaries_payable';

    public const TDS_PAYABLE = 'tds_payable';

    public const PF_PAYABLE = 'pf_payable';

    public const SALARIES = 'salaries';

    /** Prefix of the per-category expense accounts (children of 6010): "expense_category:<uuid>". */
    public const EXPENSE_CATEGORY_PREFIX = 'expense_category:';

    /**
     * code => [name, type, system key].
     *
     * @var array<string, array{0: string, 1: string, 2: string}>
     */
    public const DEFAULT_CHART = [
        '1010' => ['Cash in hand', AccountType::ASSET, self::CASH],
        '1020' => ['Card settlements', AccountType::ASSET, self::CARD],
        '1030' => ['Mobile banking (bKash / Nagad / Rocket)', AccountType::ASSET, self::MOBILE],
        '1040' => ['Bank', AccountType::ASSET, self::BANK],
        '1050' => ['Cash transfers (safe / bank deposits)', AccountType::ASSET, self::CASH_TRANSFERS],
        '1100' => ['Trade receivables (customers)', AccountType::ASSET, self::RECEIVABLES],
        '1110' => ['Courier receivables (COD)', AccountType::ASSET, self::COURIER_RECEIVABLES],
        '1200' => ['Inventory', AccountType::ASSET, self::INVENTORY],
        '1300' => ['VAT input', AccountType::ASSET, self::VAT_INPUT],
        '1400' => ['Employee advances and loans', AccountType::ASSET, self::EMPLOYEE_ADVANCES],
        '1900' => ['Suspense', AccountType::ASSET, self::SUSPENSE],
        '1910' => ['Exchange clearing', AccountType::ASSET, self::EXCHANGE_CLEARING],
        '2010' => ['Trade payables (suppliers)', AccountType::LIABILITY, self::PAYABLES],
        '2100' => ['VAT payable (output)', AccountType::LIABILITY, self::VAT_OUTPUT],
        '2200' => ['Customer store credit', AccountType::LIABILITY, self::STORE_CREDIT],
        '2210' => ['Gift cards & vouchers outstanding', AccountType::LIABILITY, self::GIFT_CARDS],
        '2400' => ['Salaries payable', AccountType::LIABILITY, self::SALARIES_PAYABLE],
        '2410' => ['Tax deducted at source', AccountType::LIABILITY, self::TDS_PAYABLE],
        '2420' => ['Provident fund', AccountType::LIABILITY, self::PF_PAYABLE],
        '3010' => ["Owner's capital", AccountType::EQUITY, self::CAPITAL],
        '3020' => ['Opening balance equity', AccountType::EQUITY, self::OPENING_EQUITY],
        '3100' => ['Retained earnings', AccountType::EQUITY, self::RETAINED_EARNINGS],
        '4010' => ['Sales', AccountType::INCOME, self::SALES],
        '4020' => ['Sales returns', AccountType::INCOME, self::SALES_RETURNS],
        '4030' => ['Delivery income', AccountType::INCOME, self::DELIVERY_INCOME],
        '4090' => ['Other income', AccountType::INCOME, self::OTHER_INCOME],
        '5010' => ['Cost of goods sold', AccountType::EXPENSE, self::COGS],
        '5020' => ['Inventory adjustments & losses', AccountType::EXPENSE, self::INVENTORY_ADJUSTMENTS],
        '6010' => ['Operating expenses', AccountType::EXPENSE, self::EXPENSES],
        '6020' => ['Courier & delivery charges', AccountType::EXPENSE, self::COURIER_CHARGES],
        '6030' => ['Promotional vouchers', AccountType::EXPENSE, self::PROMOTIONAL_VOUCHERS],
        '6050' => ['Salaries and wages', AccountType::EXPENSE, self::SALARIES],
        '6090' => ['Cash over / short', AccountType::EXPENSE, self::CASH_OVER_SHORT],
        '6095' => ['Rounding differences', AccountType::EXPENSE, self::ROUNDING],
    ];

    /**
     * ACC2: the system accounts that hold money (transfers, bank reconciliation).
     *
     * @var list<string>
     */
    public const MONEY = [self::CASH, self::CARD, self::MOBILE, self::BANK, self::CASH_TRANSFERS];

    /**
     * WAL1: the money purposes of Account mapping (a money account, may differ by branch): the
     * money system accounts and the mobile wallets.
     *
     * @var list<string>
     */
    public const MONEY_PURPOSES = [...self::MONEY, self::MOBILE_BKASH, self::MOBILE_NAGAD, self::MOBILE_ROCKET, self::MOBILE_UPAY];

    /**
     * ACC1b: the default-chart accounts that sit under another one (system key => parent key).
     *
     * @var array<string, string>
     */
    public const PARENTS = [
        self::COURIER_CHARGES => self::EXPENSES,
        self::PROMOTIONAL_VOUCHERS => self::EXPENSES,
        self::CASH_OVER_SHORT => self::EXPENSES,
        self::ROUNDING => self::EXPENSES,
    ];

    /**
     * ACC3a: the posting purposes a shop may point at an account of its own choosing (Settings →
     * Account mapping). Technical accounts (suspense, exchange clearing, opening equity, capital,
     * retained earnings) always post to their system account. Expense categories are mappable
     * too ("expense_category:<uuid>").
     *
     * @var list<string>
     */
    public const MAPPABLE = [
        self::CASH, self::CARD, self::MOBILE, self::MOBILE_BKASH, self::MOBILE_NAGAD, self::MOBILE_ROCKET, self::MOBILE_UPAY, self::BANK, self::CASH_TRANSFERS,
        self::SALES, self::SALES_RETURNS, self::DELIVERY_INCOME, self::OTHER_INCOME, self::PROMOTIONAL_VOUCHERS, self::CASH_OVER_SHORT, self::ROUNDING,
        self::INVENTORY, self::COGS, self::INVENTORY_ADJUSTMENTS, self::PAYABLES, self::VAT_INPUT,
        self::RECEIVABLES, self::COURIER_RECEIVABLES, self::COURIER_CHARGES, self::VAT_OUTPUT, self::STORE_CREDIT, self::GIFT_CARDS,
        self::SALARIES, self::SALARIES_PAYABLE, self::TDS_PAYABLE, self::PF_PAYABLE, self::EMPLOYEE_ADVANCES,
        self::EXPENSES,
    ];

    /**
     * The account type a purpose posts to (a mapped account must have it), or null for a key
     * that is not a posting purpose.
     */
    public static function naturalType(string $key): ?string
    {
        if (str_starts_with($key, self::EXPENSE_CATEGORY_PREFIX)) {
            return AccountType::EXPENSE;
        }
        if (isset(self::FALLBACKS[$key])) {
            return self::naturalType(self::FALLBACKS[$key]);
        }
        foreach (self::DEFAULT_CHART as [, $type, $systemKey]) {
            if ($systemKey === $key) {
                return $type;
            }
        }

        return null;
    }

    public static function expenseCategory(string $categoryId): string
    {
        return self::EXPENSE_CATEGORY_PREFIX.$categoryId;
    }

    /**
     * The money account a payment method lands in: cash → cash, card → card, mobile banking →
     * mobile, or its wallet's purpose (WAL1: mobile_bkash…, mobile until mapped), the Send-Money
     * methods (bkash / nagad / rocket) → their wallet's purpose, bank transfer and cheque → bank
     * (ACC1b: until ACC2 adds cheques in hand). Anything else → suspense (the caller logs it).
     */
    public static function forPaymentMethod(string $method, ?string $wallet = null): string
    {
        $walletPurpose = self::MOBILE.'_'.($method === 'mobile_banking' ? $wallet : $method);

        return match ($method) {
            'cash' => self::CASH,
            'card' => self::CARD,
            'mobile_banking', 'bkash', 'nagad', 'rocket' => isset(self::FALLBACKS[$walletPurpose]) ? $walletPurpose : self::MOBILE,
            'bank_transfer', 'cheque' => self::BANK,
            default => self::SUSPENSE,
        };
    }
}
