<?php

namespace App\Modules\Shared\Tests\Feature;

use App\Modules\Sales\Tests\Concerns\InteractsWithSales;
use App\Modules\Shared\Infrastructure\Exceptions\ApiExceptionRenderer;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\App;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Tests\TestCase;

/**
 * BN4: the field messages the application writes itself (ValidationException::withMessages,
 * custom rules) reach a Bangla staff user in Bangla (`lang/bn.json`, through ApiExceptionRenderer),
 * messages with details through `__('… :name …')`; English stays exactly as before.
 */
class ServerMessagesLanguageTest extends TestCase
{
    use InteractsWithSales, InteractsWithTenancy, RefreshDatabase;

    public function test_till_field_messages_follow_the_staff_users_language(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $soap = $this->sellable($org, 'Soap', '10.00');
        $cart = $this->cart($this->mainStoreId($org), [[$soap, '1.5']]);
        $cart['lines'][] = ['variant_id' => (string) Str::uuid(), 'quantity' => '1'];

        $this->actingAsUser($admin);
        $this->postJson('/api/v1/pos/price', $cart)->assertStatus(422)->assertJsonPath('error.details', [
            'lines.0.quantity' => ['Soap is sold in whole units (pcs).'],
            'lines.1.variant_id' => ['This product does not exist.'],
        ]);

        $admin->forceFill(['locale' => 'bn'])->save();
        $this->actingAsUser($admin->fresh());
        $this->postJson('/api/v1/pos/price', $cart)->assertStatus(422)
            ->assertJsonPath('error.code', 'VALIDATION_FAILED')
            ->assertJsonPath('error.details', [
                'lines.0.quantity' => ['Soap গোটা ইউনিটে বিক্রি হয় (pcs)।'],
                'lines.1.variant_id' => ['পণ্যটি নেই।'],
            ]);
        $this->assertSame('en', App::getLocale());
    }

    public function test_the_renderer_translates_known_messages_and_keeps_the_rest(): void
    {
        $render = fn () => (new ApiExceptionRenderer)(ValidationException::withMessages([
            'amount' => ['The amount must be greater than zero.'],
            'lines.0.serials' => [__('Already sold: :serials.', ['serials' => 'SN-1, SN-2'])],
            'note' => ['A message nobody translated.'],
        ]), Request::create('/api/v1/anything'))->getData(true)['error']['details'];

        $this->assertSame([
            'amount' => ['The amount must be greater than zero.'],
            'lines.0.serials' => ['Already sold: SN-1, SN-2.'],
            'note' => ['A message nobody translated.'],
        ], $render());

        App::setLocale('bn');
        try {
            $this->assertSame([
                'amount' => ['অঙ্ক শূন্যের বেশি হতে হবে।'],
                'lines.0.serials' => ['আগেই বিক্রি হয়েছে: SN-1, SN-2।'],
                'note' => ['A message nobody translated.'],
            ], $render());
            $this->assertSame('ক্যাশ দিয়ে সর্বোচ্চ 50.00 ফেরত দেওয়া যায়।', __('At most :amount can be refunded by :method.', ['amount' => '50.00', 'method' => __('Cash')]));
        } finally {
            App::setLocale('en');
        }
    }

    public function test_laravels_password_reset_mail_has_bangla_text(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $mail = fn () => (new ResetPassword('token'))->toMail($admin);

        $english = $mail();
        $this->assertSame('Reset your password', $english->subject);
        $this->assertSame('Reset Password', $english->actionText);

        App::setLocale('bn');
        try {
            $bangla = $mail();
            $this->assertSame('পাসওয়ার্ড রিসেট করুন', $bangla->subject);
            $this->assertSame('পাসওয়ার্ড রিসেট করুন', $bangla->actionText);
            $this->assertStringContainsString('মিনিট পরে শেষ হবে', implode(' ', array_merge($bangla->introLines, $bangla->outroLines)));
            $html = (string) $bangla->render();
            $this->assertStringContainsString('সর্বস্বত্ব সংরক্ষিত।', $html);
            $this->assertStringContainsString('ধন্যবাদান্তে,', $html);
        } finally {
            App::setLocale('en');
        }
    }

    public function test_every_bangla_message_keeps_its_placeholders_and_latin_digits(): void
    {
        $messages = json_decode((string) file_get_contents(lang_path('bn.json')), true, flags: JSON_THROW_ON_ERROR);
        $this->assertGreaterThan(200, count($messages));
        $placeholders = function (string $text): array {
            preg_match_all('/:([a-z_]+)/', $text, $found);
            sort($found[1]);

            return $found[1];
        };
        foreach ($messages as $english => $bangla) {
            $this->assertSame($placeholders($english), $placeholders($bangla), $english);
            $this->assertDoesNotMatchRegularExpression('/[০-৯]/u', $bangla, $english);
        }
    }
}
