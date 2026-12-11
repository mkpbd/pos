<?php

use App\Modules\Shared\Domain\MobileWallet;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * WAL1: which mobile wallet (bKash, Nagad, Rocket, Upay) a `mobile_banking` ledger entry went
 * through. Nullable: older entries and payments without a wallet stay plain mobile banking.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('payments', function (Blueprint $table) {
            $table->string('wallet', 20)->nullable()->after('method');
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement(MobileWallet::checkSql('payments'));
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_wallet_check');
        }
        Schema::table('payments', fn (Blueprint $table) => $table->dropColumn('wallet'));
    }
};
