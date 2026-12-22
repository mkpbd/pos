<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\CustomerAccounts\Infrastructure\Models\CustomerAccount;
use App\Modules\CustomerAccounts\Infrastructure\Notifications\VerifyCustomerEmail;
use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\App;
use Illuminate\Support\Facades\Notification;
use Tests\TestCase;

/**
 * SF-01: on the storefront, the server's field messages (Laravel validation, lang/bn) follow the
 * shopper's language (`?lang=`), as they follow the staff user's language in the admin. English
 * and requests without `lang` are unchanged, the locale does not leak out of the request, and
 * the shop's e-mails are not built in the shopper's language by accident.
 */
class ShopperMessageLanguageTest extends TestCase
{
    use ActsAsShopper, BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const STORE = 'http://berry.test/api/v1/store';

    /** @var array<string, mixed> */
    private array $t;

    /** @var array<string, mixed> */
    private array $product;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        config(['pos.auth_rate_limit' => 100]);

        $this->t = $this->openStore('Berry Kids', 'berry.test');
        $this->product = $this->makeProduct($this->t['unit']->id, 'Juice', [['JUICE', '120.00']], ['track_stock' => false]);
        $this->publish($this->product['id']);
        $this->asVisitor();
    }

    public function test_registration_field_messages_follow_the_shoppers_language(): void
    {
        $bad = ['name' => '', 'email' => 'not-an-e-mail', 'password' => 'secret-pass1', 'password_confirmation' => 'secret-pass1'];

        $this->browse('POST', self::STORE.'/account/register?lang=bn', $bad)->assertUnprocessable()
            ->assertJsonPath('error.details.name.0', 'নাম দিতে হবে।')
            ->assertJsonPath('error.details.email.0', 'ইমেইল একটি সঠিক ইমেইল ঠিকানা হতে হবে।');
        $this->assertSame('en', App::getLocale(), 'the locale is restored after the request');

        // English, and no `lang` at all: the same texts as before.
        $this->browse('POST', self::STORE.'/account/register?lang=en', $bad)->assertUnprocessable()
            ->assertJsonPath('error.details.name.0', 'The name field is required.');
        $this->browse('POST', self::STORE.'/account/register', $bad)->assertUnprocessable()
            ->assertJsonPath('error.details.email.0', 'The email field must be a valid email address.');

        // An e-mail that already has an account.
        $this->registerShopper('berry.test', 'rina@example.test');
        $this->browse('POST', self::STORE.'/account/logout')->assertNoContent();
        $this->browse('POST', self::STORE.'/account/register?lang=bn', [
            'name' => 'Rina', 'email' => 'rina@example.test', 'password' => 'secret-pass1', 'password_confirmation' => 'secret-pass1',
        ])->assertUnprocessable()->assertJsonPath('error.details.email.0', 'এই ইমেইল আগেই ব্যবহার হয়েছে।');

        // The confirmation e-mail is queued without the shopper's request locale.
        Notification::assertSentTimes(VerifyCustomerEmail::class, 1);
        Notification::assertSentTo(
            $this->inTenant($this->t['organization'], fn () => CustomerAccount::query()->firstOrFail()),
            VerifyCustomerEmail::class,
            fn (VerifyCustomerEmail $mail) => $mail->locale === null,
        );
    }

    public function test_account_cart_tracking_and_wishlist_messages_follow_the_shoppers_language(): void
    {
        $variant = $this->product['variants'][0]['id'];

        // The cart's own rule (a literal message passed through the translator) and a framework rule.
        $this->browse('POST', self::STORE.'/cart/items?lang=bn', ['variant_id' => $variant, 'quantity' => '1.5'])->assertUnprocessable()
            ->assertJsonPath('error.details.quantity.0', 'এই পণ্য গোটা ইউনিটে বিক্রি হয়।');
        $this->browse('POST', self::STORE.'/cart/items', ['variant_id' => $variant, 'quantity' => '1.5'])->assertUnprocessable()
            ->assertJsonPath('error.details.quantity.0', 'This product is sold in whole units.');
        $this->browse('POST', self::STORE.'/cart/items?lang=bn', ['variant_id' => $variant, 'quantity' => '1000'])->assertUnprocessable()
            ->assertJsonPath('error.details.quantity.0', 'পরিমাণ 999-এর বেশি হতে পারবে না।');

        // Order tracking: framework rules with the shop's attribute names.
        $this->browse('GET', self::STORE.'/orders/track?lang=bn')->assertUnprocessable()
            ->assertJsonPath('error.details.number.0', 'নম্বর দিতে হবে।')
            ->assertJsonPath('error.details.phone.0', 'ফোন নম্বর দিতে হবে।');

        // Signed in: a wrong current password, and a product that cannot be saved.
        $this->registerShopper('berry.test');
        $this->browse('PUT', self::STORE.'/account/password?lang=bn', [
            'current_password' => 'wrong-pass1', 'password' => 'newer-pass2', 'password_confirmation' => 'newer-pass2',
        ])->assertUnprocessable()->assertJsonPath('error.details.current_password.0', 'বর্তমান পাসওয়ার্ড ভুল।');
        $this->browse('POST', self::STORE.'/wishlist/items?lang=bn', ['product_id' => '00000000-0000-7000-8000-000000000000'])->assertUnprocessable()
            ->assertJsonPath('error.details.product_id.0', 'এই পণ্যটি এখন পাওয়া যাচ্ছে না।');
        $this->browse('POST', self::STORE.'/wishlist/items', ['product_id' => '00000000-0000-7000-8000-000000000000'])->assertUnprocessable()
            ->assertJsonPath('error.details.product_id.0', 'This product is not available.');
        $this->assertSame('en', App::getLocale());
    }
}
