<?php

namespace Database\Seeders;

use App\Modules\Accounting\Application\Actions\SetOpeningBalances;
use App\Modules\Accounting\Application\Services\AccountingSettings;
use App\Modules\Accounting\Application\Services\AutomaticPosting;
use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Accounting\Infrastructure\Models\Account;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Users\Infrastructure\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Database\Seeder;

/**
 * ACC1 demo books: the default chart of accounts, posting from 90 days ago (so all the demo
 * history above is in the books), opening balances 90 days ago (cash in hand 20,000.00 and bank
 * 150,000.00 against opening balance equity) and every demo document posted. Runs last.
 */
class DemoAccountingSeeder extends Seeder
{
    public function run(
        string $organizationId,
        string $adminId,
        TenantContext $tenant,
        AccountingSettings $settings,
        SetOpeningBalances $openingBalances,
        AutomaticPosting $posting,
    ): void {
        $tenant->runAs($organizationId, function () use ($organizationId, $adminId, $settings, $openingBalances, $posting) {
            $from = CarbonImmutable::parse($settings->today($organizationId))->subDays(90)->toDateString();
            $settings->update($organizationId, ['posted_from' => $from]);

            $accounts = Account::query()->whereIn('system_key', [SystemAccount::CASH, SystemAccount::BANK])->pluck('id', 'system_key');
            $openingBalances(User::query()->findOrFail($adminId), $organizationId, [
                'date' => $from,
                'memo' => 'Opening balances',
                'lines' => [
                    ['account_id' => $accounts[SystemAccount::CASH], 'debit' => '20000.00'],
                    ['account_id' => $accounts[SystemAccount::BANK], 'debit' => '150000.00'],
                ],
            ]);

            $posting->backfill($organizationId, $from);
        });
    }
}
