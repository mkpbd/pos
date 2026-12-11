<?php

use App\Modules\Shared\Domain\MobileWallet;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * WAL1: the mobile wallet (bKash, Nagad, Rocket, Upay) of a `mobile_banking` sale payment,
 * return refund and customer payment. Nullable: older rows stay plain mobile banking.
 */
return new class extends Migration
{
    private const TABLES = ['sale_payments', 'sale_return_refunds', 'customer_payments'];

    public function up(): void
    {
        foreach (self::TABLES as $name) {
            Schema::table($name, function (Blueprint $table) {
                $table->string('wallet', 20)->nullable()->after('method');
            });
            if (DB::getDriverName() === 'pgsql') {
                DB::statement(MobileWallet::checkSql($name));
            }
        }
    }

    public function down(): void
    {
        foreach (self::TABLES as $name) {
            if (DB::getDriverName() === 'pgsql') {
                DB::statement("ALTER TABLE {$name} DROP CONSTRAINT IF EXISTS {$name}_wallet_check");
            }
            Schema::table($name, fn (Blueprint $table) => $table->dropColumn('wallet'));
        }
    }
};
