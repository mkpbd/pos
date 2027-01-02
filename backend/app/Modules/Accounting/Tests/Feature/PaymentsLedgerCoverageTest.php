<?php

namespace App\Modules\Accounting\Tests\Feature;

use App\Modules\Accounting\Application\Posting\PostingRules;
use App\Modules\Payments\Domain\PaymentSource;
use ReflectionClass;
use Tests\TestCase;

/**
 * ACC1b: every kind of money the payments ledger records is posted to the books — each
 * payments-ledger source type maps to the registered posting rule whose journal carries it.
 */
class PaymentsLedgerCoverageTest extends TestCase
{
    /** Payments-ledger source type => the journal source type (posting rule) that posts it. */
    private const POSTED_BY = [
        'sale' => 'sale',
        'sale_cancellation' => 'sale_cancellation',
        'sale_return' => 'sale_return',
        'customer_payment' => 'customer_payment',
        'customer_payment_void' => 'customer_payment_void',
        // Expenses and other income (one rule; COD courier fees and amounts on account are
        // posted with their COD remittance / landed cost voucher instead).
        'expense' => 'expense',
        'income' => 'expense',
        'expense_void' => 'expense_void',
        'income_void' => 'expense_void',
        'supplier_payment' => 'supplier_payment',
        'supplier_payment_void' => 'supplier_payment_void',
        'supplier_refund' => 'supplier_refund',
        'supplier_refund_void' => 'supplier_refund_void',
        'store_credit_top_up' => 'store_credit_top_up',
        'store_credit_withdrawal' => 'store_credit_withdrawal',
        'gift_card_sale' => 'gift_card_sale',
        'cash_in' => 'cash_in',
        'cash_out' => 'cash_out',
        'safe_drop' => 'safe_drop',
        'layaway_deposit' => 'layaway_deposit',
        'layaway_refund' => 'layaway_refund',
        'online_order' => 'web_order_payment',
        'online_order_refund' => 'web_order_refund',
    ];

    /**
     * Call sites whose type is computed (file under app/Modules => the types it can write).
     *
     * @var array<string, list<string>>
     */
    private const COMPUTED = [
        'Expenses/Application/Actions/RecordExpense.php' => ['expense', 'income'],
        'Expenses/Application/Actions/RecordSystemExpense.php' => ['expense'],
        'Expenses/Application/Actions/VoidExpense.php' => ['expense_void', 'income_void'],
        'Payments/Application/Actions/RecordCashMovement.php' => ['cash_in', 'cash_out', 'safe_drop'],
        'Purchasing/Application/Actions/VoidSupplierMoney.php' => [PaymentSource::SUPPLIER_PAYMENT_VOID, PaymentSource::SUPPLIER_REFUND_VOID],
    ];

    public function test_every_payments_ledger_type_is_posted_by_a_registered_rule(): void
    {
        $rules = app(PostingRules::class);
        foreach (self::POSTED_BY as $ledgerType => $sourceType) {
            $this->assertTrue($rules->has($sourceType), "The payments-ledger type \"{$ledgerType}\" is posted by \"{$sourceType}\", which has no posting rule.");
        }
    }

    /**
     * The list above is the code's: a scan of `new PaymentSource(` and the PaymentSource
     * constants in app/Modules finds exactly these types.
     */
    public function test_the_list_matches_the_types_the_code_writes(): void
    {
        $found = array_values((new ReflectionClass(PaymentSource::class))->getConstants());
        $root = app_path('Modules');
        $files = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($root, \FilesystemIterator::SKIP_DOTS));
        foreach ($files as $file) {
            $path = str_replace('\\', '/', substr($file->getPathname(), strlen($root) + 1));
            if (! str_ends_with($path, '.php') || str_contains($path, '/Tests/')) {
                continue;
            }
            preg_match_all('/new PaymentSource\(\s*([^,]+),/', (string) file_get_contents($file->getPathname()), $calls);
            foreach ($calls[1] as $type) {
                if (preg_match("/^'([a-z_]+)'$/", trim($type), $literal) === 1) {
                    $found[] = $literal[1];
                } elseif (! str_contains($type, 'PaymentSource::')) { // the constants are all counted above
                    $this->assertArrayHasKey($path, self::COMPUTED, "{$path} writes a computed payments-ledger type ({$type}): list the types it can write.");
                    array_push($found, ...self::COMPUTED[$path]);
                }
            }
        }

        $found = array_values(array_unique($found));
        sort($found);
        $listed = array_keys(self::POSTED_BY);
        sort($listed);
        $this->assertSame($listed, $found, 'A payments-ledger type was added or removed: map it to the rule that posts it.');
    }
}
