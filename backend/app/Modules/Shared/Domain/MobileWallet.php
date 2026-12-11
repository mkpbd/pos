<?php

namespace App\Modules\Shared\Domain;

/**
 * WAL1: the mobile financial service a `mobile_banking` payment went through. Optional on every
 * mobile payment (older ones and API clients that do not send it stay "mobile banking"); it
 * lets each wallet land in its own money account (Accounting → Account mapping) and splits the
 * reports and the register summary per wallet.
 */
enum MobileWallet: string
{
    case Bkash = 'bkash';
    case Nagad = 'nagad';
    case Rocket = 'rocket';
    case Upay = 'upay';

    public function label(): string
    {
        return match ($this) {
            self::Bkash => 'bKash',
            self::Nagad => 'Nagad',
            self::Rocket => 'Rocket',
            self::Upay => 'Upay',
        };
    }

    /**
     * The wallet of a payment given as method + optional wallet strings (validated input):
     * kept only on mobile banking, dropped otherwise.
     */
    public static function forMethod(string $method, ?string $wallet): ?self
    {
        return $method === 'mobile_banking' && $wallet !== null && $wallet !== '' ? self::from($wallet) : null;
    }

    /** @return list<string> */
    public static function values(): array
    {
        return array_map(fn (self $w) => $w->value, self::cases());
    }

    /** The CHECK of a `wallet` column next to a `method` column (PostgreSQL). */
    public static function checkSql(string $table): string
    {
        $list = implode(', ', array_map(fn (string $v) => "'{$v}'", self::values()));

        return "ALTER TABLE {$table} ADD CONSTRAINT {$table}_wallet_check CHECK (wallet IS NULL OR (wallet IN ({$list}) AND method = 'mobile_banking'))";
    }
}
