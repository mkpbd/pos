<?php

namespace App\Modules\Accounting\Domain;

/**
 * ACC3b: the head an account sits under in the financial statements (Non-current assets,
 * Current assets, Revenue, Cost of sales…). Stored on top-level accounts as
 * `accounts.statement_group` (null = the default below); a sub-account always follows its
 * top-level account so a parent and its children never land under different heads.
 */
final class StatementGroup
{
    public const NON_CURRENT_ASSETS = 'non_current_assets';

    public const CURRENT_ASSETS = 'current_assets';

    public const NON_CURRENT_LIABILITIES = 'non_current_liabilities';

    public const CURRENT_LIABILITIES = 'current_liabilities';

    public const EQUITY = 'equity';

    public const REVENUE = 'revenue';

    public const OTHER_INCOME = 'other_income';

    public const COST_OF_SALES = 'cost_of_sales';

    public const OPERATING_EXPENSES = 'operating_expenses';

    public const OTHER_EXPENSES = 'other_expenses';

    /**
     * The groups of each account type, in statement order (the first is the type's default).
     *
     * @var array<string, list<string>>
     */
    public const BY_TYPE = [
        AccountType::ASSET => [self::CURRENT_ASSETS, self::NON_CURRENT_ASSETS],
        AccountType::LIABILITY => [self::CURRENT_LIABILITIES, self::NON_CURRENT_LIABILITIES],
        AccountType::EQUITY => [self::EQUITY],
        AccountType::INCOME => [self::REVENUE, self::OTHER_INCOME],
        AccountType::EXPENSE => [self::OPERATING_EXPENSES, self::COST_OF_SALES, self::OTHER_EXPENSES],
    ];

    /** Default-chart accounts that do not take their type's default group. */
    private const SYSTEM_DEFAULTS = [
        SystemAccount::COGS => self::COST_OF_SALES,
        SystemAccount::INVENTORY_ADJUSTMENTS => self::COST_OF_SALES,
        SystemAccount::OTHER_INCOME => self::OTHER_INCOME,
    ];

    /** @return list<string> every group */
    public static function all(): array
    {
        return array_merge(...array_values(self::BY_TYPE));
    }

    /** Whether the group suits an account of the type. */
    public static function fits(string $type, string $group): bool
    {
        return in_array($group, self::BY_TYPE[$type] ?? [], true);
    }

    /** The group an account takes when none is stored (or the stored one no longer fits its type). */
    public static function effective(string $type, ?string $systemKey, ?string $stored): string
    {
        if ($stored !== null && self::fits($type, $stored)) {
            return $stored;
        }
        $default = $systemKey !== null ? (self::SYSTEM_DEFAULTS[$systemKey] ?? null) : null;

        return $default !== null && self::fits($type, $default) ? $default : self::BY_TYPE[$type][0];
    }
}
