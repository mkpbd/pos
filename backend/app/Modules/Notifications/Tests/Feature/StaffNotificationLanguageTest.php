<?php

namespace App\Modules\Notifications\Tests\Feature;

use App\Modules\Authentication\Infrastructure\Notifications\TwoFactorChangedNotification;
use App\Modules\Inventory\Infrastructure\Console\SendPendingWriteOffsCommand;
use App\Modules\Inventory\Tests\Concerns\InteractsWithStock;
use App\Modules\Purchasing\Infrastructure\Console\SendOverduePurchaseOrdersCommand;
use App\Modules\Purchasing\Infrastructure\Console\SendSupplierBillsDueCommand;
use App\Modules\Reports\Infrastructure\Notifications\DailySummaryNotification;
use App\Modules\Shared\Application\Localization\LocalizedText;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Notifications\ChannelManager;
use Illuminate\Notifications\SendQueuedNotifications;
use Illuminate\Support\Facades\App;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Symfony\Component\Mailer\SentMessage;
use Symfony\Component\Mime\Email;
use Tests\TestCase;

/**
 * BN4: one staff notification reaches a Bangla and an English user, each in their own language
 * (User::preferredLocale) — bell payload and e-mail, sent at once or through the queue. English
 * text is byte-for-byte what it was before.
 */
class StaffNotificationLanguageTest extends TestCase
{
    use InteractsWithStock, InteractsWithTenancy, RefreshDatabase;

    public function test_a_low_stock_alert_reads_in_each_recipients_language_whoever_triggered_it(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $main] = $this->provisionTenant();
        $this->setLocale($admin, 'bn');
        $clerk = $this->createUserWithRole($org, SystemRole::InventoryManager, [$main->id]);
        $variant = $this->stockedVariant($org, 'Mango Juice', reorderLevel: '5');
        $store = $this->mainStoreId($org);

        // The Bangla admin makes the change (the request runs in Bangla).
        $this->actingAsUser($admin->fresh())->adjust($store, 'opening', ['variant_id' => $variant->id, 'quantity' => '6', 'unit_cost' => '1']);
        $this->adjust($store, 'damage', ['variant_id' => $variant->id, 'quantity' => '-2']);

        $bn = $this->getJson('/api/v1/notifications')->assertOk()->json('data.0.data');
        $this->assertSame('স্টক কম: Mango Juice', $bn['title']);
        $this->assertStringContainsString('Main Store-এ আছে 4.000 pcs, রিঅর্ডার লেভেল 5.000।', $bn['message']);
        $this->assertSame('4.000', $bn['quantity']);

        $en = $this->actingAsUser($clerk)->getJson('/api/v1/notifications')->assertOk()->json('data.0.data');
        $this->assertSame('Low stock: Mango Juice', $en['title']);
        $this->assertStringEndsWith(') is at 4.000 pcs in Main Store — reorder level 5.000.', $en['message']);
        $this->assertSame(array_keys($en), array_keys($bn));
    }

    public function test_a_queued_staff_email_is_written_in_the_recipients_language(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $main] = $this->provisionTenant();
        $bangla = $this->createUserWithRole($org, SystemRole::Cashier, [$main->id]);
        $this->setLocale($bangla, 'bn');

        // Sent from a Bangla request: the English user's e-mail is still English.
        App::setLocale('bn');
        $admin->notify(new TwoFactorChangedNotification(TwoFactorChangedNotification::ENABLED));
        $bangla->fresh()->notify(new TwoFactorChangedNotification(TwoFactorChangedNotification::ENABLED));
        App::setLocale('en');

        $sent = $this->sentMail();
        $this->assertCount(2, $sent);
        $english = $sent[$admin->email];
        $this->assertSame('Two-factor sign-in was turned on', $english->getSubject());
        $this->assertStringContainsString('Two-factor sign-in was turned on for your account.', (string) $english->getHtmlBody());
        $this->assertStringContainsString('Regards,', (string) $english->getHtmlBody());
        $this->assertStringContainsString('Open your profile', (string) $english->getHtmlBody());

        $bn = $sent[$bangla->email];
        $this->assertSame('টু-ফ্যাক্টর সাইন-ইন চালু হয়েছে', $bn->getSubject());
        $html = (string) $bn->getHtmlBody();
        $this->assertStringContainsString('আপনার অ্যাকাউন্টে টু-ফ্যাক্টর সাইন-ইন চালু হয়েছে।', $html);
        $this->assertStringContainsString('প্রোফাইল খুলুন', $html);
        $this->assertStringContainsString('হ্যালো!', $html);
        $this->assertStringContainsString('ধন্যবাদান্তে,', $html);
        $this->assertStringContainsString('বোতামে ক্লিক করতে সমস্যা হলে', $html);
        $this->assertStringNotContainsString('Regards,', $html);
    }

    public function test_the_daily_summary_survives_the_queue_and_reads_in_each_language(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $main] = $this->provisionTenant();
        $owner = $this->createUserWithRole($org, SystemRole::BranchManager, [$main->id]);
        $this->setLocale($owner, 'bn');
        $payload = [
            'title' => new LocalizedText('notifications.daily_summary.title', ['date' => LocalizedText::date(CarbonImmutable::parse('2026-12-05'))]),
            'message' => new LocalizedText('notifications.daily_summary.message', [
                'total' => '110.00', 'currency' => 'BDT', 'cash' => '110.00', 'refunds' => '0.00',
                'sales' => LocalizedText::choice('notifications.daily_summary.sales', 2),
                'web' => LocalizedText::choice('notifications.daily_summary.web_orders', 1),
                'low' => LocalizedText::choice('notifications.daily_summary.items', 0),
            ]),
            'date' => '2026-12-05', 'currency' => 'BDT', 'sales_total' => '110.00', 'sales_count' => 2, 'web_orders' => 1,
            'cash_collected' => '110.00', 'refunds' => '0.00', 'top_products' => [['product_id' => 'p', 'name' => 'Mango Juice', 'quantity' => '2', 'net_sales' => '110.00']],
            'low_stock_count' => 0, 'supplier_bills' => null, 'overdue_purchase_orders' => null, 'link' => '/dashboard',
        ];

        Queue::fake();
        $admin->notify(new DailySummaryNotification($payload));
        $owner->fresh()->notify(new DailySummaryNotification($payload));
        $jobs = Queue::pushed(SendQueuedNotifications::class);
        $this->assertCount(4, $jobs); // database + mail, per recipient
        foreach ($jobs as $job) {
            unserialize(serialize($job))->handle(app(ChannelManager::class));
        }

        $data = fn (User $user) => json_decode((string) DB::table('notifications')->where('notifiable_id', $user->id)->value('data'), true);
        $this->assertSame('Daily summary for 5 Dec 2026', $data($admin)['title']);
        $this->assertSame('Sales 110.00 BDT from 2 sales and 1 web order; cash collected 110.00 BDT; refunds 0.00 BDT; 0 items low on stock.', $data($admin)['message']);
        $this->assertSame('দৈনিক সারাংশ: 5 ডিসেম্বর 2026', $data($owner)['title']);
        $this->assertSame('বিক্রি 110.00 BDT (2টি বিক্রি, 1টি ওয়েব অর্ডার); ক্যাশ জমা 110.00 BDT; রিফান্ড 0.00 BDT; স্টক কম 0টি পণ্য।', $data($owner)['message']);

        $sent = $this->sentMail();
        $this->assertSame('Daily summary for 5 Dec 2026', $sent[$admin->email]->getSubject());
        $this->assertStringContainsString('Sales: 110.00 BDT from 2 sale(s)', (string) $sent[$admin->email]->getHtmlBody());
        $this->assertStringContainsString('Top products: Mango Juice (110.00 BDT)', (string) $sent[$admin->email]->getHtmlBody());
        $this->assertSame('দৈনিক সারাংশ: 5 ডিসেম্বর 2026', $sent[$owner->email]->getSubject());
        $this->assertStringContainsString('সবচেয়ে বেশি বিক্রি: Mango Juice (110.00 BDT)', (string) $sent[$owner->email]->getHtmlBody());
        $this->assertStringContainsString('ড্যাশবোর্ড খুলুন', (string) $sent[$owner->email]->getHtmlBody());
    }

    public function test_counted_messages_keep_their_english_wording(): void
    {
        $text = function (array $payload, string $locale = 'en'): string {
            App::setLocale($locale);

            return LocalizedText::resolveIn($payload)['message'];
        };
        $writeOff = ['id' => 'w', 'number' => 'ADJ-1', 'reason' => 'damage', 'created_at' => '2026-12-01'];

        $this->assertSame('1 write-off is waiting for your approval for more than a day.', $text(SendPendingWriteOffsCommand::payload([$writeOff], '2026-12-05')));
        $this->assertSame('2 write-offs are waiting for your approval for more than a day.', $text(SendPendingWriteOffsCommand::payload([$writeOff, $writeOff], '2026-12-05')));

        $late = fn (int $orders, int $days, int $followUps) => SendOverduePurchaseOrdersCommand::payload(['overdue_count' => $orders, 'most_days_late' => $days, 'follow_ups_due_count' => $followUps], '2026-12-05');
        $this->assertSame('1 purchase order overdue (up to 1 day late); 2 follow-ups due.', $text($late(1, 1, 2)));
        $this->assertSame('3 purchase orders overdue (up to 9 days late); 1 follow-up due.', $text($late(3, 9, 1)));
        $this->assertSame('0 purchase orders overdue; 1 follow-up due.', $text($late(0, 0, 1)));
        $this->assertSame('সময় পেরোনো ক্রয় অর্ডার 3টি (সর্বোচ্চ 9 দিন দেরি); বাকি ফলো-আপ 1টি।', $text($late(3, 9, 1), 'bn'));

        $bills = fn (int $days) => SendSupplierBillsDueCommand::payload(['overdue_count' => 1, 'overdue_amount' => '500.00', 'due_soon_count' => 2, 'due_soon_amount' => '75.50'], '2026-12-05', $days);
        $this->assertSame('1 bill overdue (500.00); 2 bills due within 1 day (75.50).', $text($bills(1)));
        $this->assertSame('1 bill overdue (500.00); 2 bills due within 7 days (75.50).', $text($bills(7)));
        $this->assertSame('মেয়াদ পেরোনো 1টি বিল (500.00); 7 দিনের মধ্যে পরিশোধযোগ্য 2টি বিল (75.50)।', $text($bills(7), 'bn'));

        // Dates: English as before ("j M, g:i A"); Bangla month names with Latin digits and a 24-hour clock.
        $at = CarbonImmutable::parse('2026-12-05 14:30:00');
        App::setLocale('en');
        $this->assertSame('5 Dec, 2:30 PM', LocalizedText::dateTime($at)->resolve());
        App::setLocale('bn');
        $this->assertSame('5 ডিসেম্বর, 14:30', LocalizedText::dateTime($at)->resolve());
        // Enum words: translated in Bangla, the enum's own English label otherwise.
        $this->assertSame('ভুল পণ্য এসেছে', LocalizedText::label('notifications.labels.return_reason.wrong_item', 'Wrong item received')->resolve());
        App::setLocale('en');
        $this->assertSame('Wrong item received', LocalizedText::label('notifications.labels.return_reason.wrong_item', 'Wrong item received')->resolve());
    }

    private function setLocale(User $user, string $locale): void
    {
        DB::table('users')->where('id', $user->id)->update(['locale' => $locale]);
    }

    /**
     * @return array<string, Email> sent e-mails by recipient address
     */
    private function sentMail(): array
    {
        $sent = [];
        /** @var SentMessage $message */
        foreach (Mail::getSymfonyTransport()->messages() as $message) {
            $email = $message->getOriginalMessage();
            $sent[$email->getTo()[0]->getAddress()] = $email;
        }

        return $sent;
    }
}
