<?php

namespace App\Modules\Accounting\Domain;

/** ACC1: account types and their normal balance side. */
final class AccountType
{
    public const ASSET = 'asset';

    public const LIABILITY = 'liability';

    public const EQUITY = 'equity';

    public const INCOME = 'income';

    public const EXPENSE = 'expense';

    public const ALL = [self::ASSET, self::LIABILITY, self::EQUITY, self::INCOME, self::EXPENSE];

    /** Assets and expenses grow with debits; liabilities, equity and income with credits. */
    public static function isDebitNormal(string $type): bool
    {
        return $type === self::ASSET || $type === self::EXPENSE;
    }
}
