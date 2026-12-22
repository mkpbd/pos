<?php

namespace App\Modules\Authentication\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\App;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * BN1 §1: a staff user's admin language (`users.locale`), `PATCH /profile/locale`, and the
 * server's validation messages in that language (sign-in routes: `X-Locale`). The storefront,
 * jobs and stored data are not affected.
 */
class StaffLocaleTest extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    /** The locale a dispatched job ran in (closure jobs are serialized: no references). */
    public static ?string $jobLocale = null;

    public function test_a_user_changes_their_own_locale_and_it_is_audited(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        $this->assertSame('en', $admin->fresh()->locale);

        $this->patchJson('/api/v1/profile/locale', ['locale' => 'bn'])->assertUnauthorized();

        $this->actingAsUser($admin);
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.locale', 'en')->assertJsonPath('data.user.locale', 'en');

        $this->patchJson('/api/v1/profile/locale', ['locale' => 'fr'])->assertStatus(422)->assertJsonValidationErrors('locale', 'error.details');
        $this->patchJson('/api/v1/profile/locale', [])->assertStatus(422)->assertJsonValidationErrors('locale', 'error.details');
        // Own row only: there is no way to name another user.
        $this->patchJson('/api/v1/profile/locale', ['locale' => 'bn', 'user_id' => $cashier->id])
            ->assertOk()->assertJsonPath('data', ['locale' => 'bn']);
        $this->assertSame('bn', $admin->fresh()->locale);
        $this->assertSame('en', $cashier->fresh()->locale);

        $this->actingAsUser($admin);
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.locale', 'bn')->assertJsonPath('data.user.locale', 'bn');
        $this->getJson("/api/v1/users/{$admin->id}")->assertOk()->assertJsonPath('data.locale', 'bn');

        // The same language again changes nothing and is not audited.
        $this->patchJson('/api/v1/profile/locale', ['locale' => 'bn'])->assertOk()->assertJsonPath('data.locale', 'bn');

        $audit = AuditLog::query()->withoutGlobalScopes()->where('action', 'user.locale_changed')->get();
        $this->assertCount(1, $audit);
        $this->assertSame([$admin->id, $admin->id, ['locale' => 'en'], ['locale' => 'bn']], [
            $audit[0]->subject_id, $audit[0]->user_id, $audit[0]->old_values, $audit[0]->new_values,
        ]);
    }

    public function test_the_database_only_accepts_en_or_bn(): void
    {
        ['admin' => $admin] = $this->provisionTenant();

        $this->expectException(QueryException::class);
        DB::table('users')->where('id', $admin->id)->update(['locale' => 'fr']);
    }

    public function test_validation_errors_follow_the_signed_in_users_locale(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $cart = ['store_id' => 'not-a-store', 'lines' => [['variant_id' => 'nope', 'quantity' => '1']]];

        $this->actingAsUser($admin);
        $this->postJson('/api/v1/pos/price', $cart)->assertStatus(422)
            ->assertJsonPath('error.code', 'VALIDATION_FAILED')
            ->assertJsonPath('error.details.store_id.0', 'The store id field must be a valid UUID.')
            ->assertJsonPath('error.details', fn (array $errors) => str_starts_with($errors['lines.0.variant_id'][0], 'The ') && str_ends_with($errors['lines.0.variant_id'][0], 'must be a valid UUID.'));
        // The header is for the sign-in pages only: a signed-in user's stored language wins.
        $this->postJson('/api/v1/pos/price', $cart, ['X-Locale' => 'bn'])->assertStatus(422)
            ->assertJsonPath('error.details.store_id.0', 'The store id field must be a valid UUID.');

        $admin->forceFill(['locale' => 'bn'])->save();
        $this->actingAsUser($admin);
        $this->postJson('/api/v1/pos/price', $cart, ['X-Locale' => 'en'])->assertStatus(422)
            ->assertJsonPath('error.details.store_id.0', 'স্টোর একটি সঠিক UUID হতে হবে।')
            ->assertJsonPath('error.details', fn (array $errors) => $errors['lines.0.variant_id'] === ['পণ্য একটি সঠিক UUID হতে হবে।']);
        $this->putJson('/api/v1/profile/pin', ['current_password' => 'password1'])->assertStatus(422)
            ->assertJsonPath('error.details.pin.0', 'PIN দিতে হবে।');
        $this->patchJson('/api/v1/profile/locale', ['locale' => 'fr'])->assertStatus(422)
            ->assertJsonPath('error.details.locale.0', 'বেছে নেওয়া ভাষা সঠিক নয়।');

        // Reset after every request.
        $this->assertSame('en', App::getLocale());
    }

    /** BN2a: one field name per area of the sales side reads in Bangla. */
    public function test_the_sales_side_field_names_are_in_bangla(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $admin->forceFill(['locale' => 'bn'])->save();
        $this->actingAsUser($admin);
        $key = fn () => ['Idempotency-Key' => (string) Str::uuid()];

        // Sales (list filters)
        $this->getJson('/api/v1/sales?from=2026-02-10&to=2026-02-01')->assertStatus(422)
            ->assertJsonPath('error.details.to.0', 'শেষ তারিখ অবশ্যই শুরুর তারিখ বা তার পরের তারিখ হতে হবে।');
        // Returns
        $this->postJson('/api/v1/returns', ['sale_id' => (string) Str::uuid(), 'lines' => [['sale_line_id' => 'nope', 'quantity' => '1']]], $key())
            ->assertStatus(422)->assertJsonPath('error.details', fn (array $errors) => $errors['lines.0.sale_line_id'] === ['ফেরতের পণ্য একটি সঠিক UUID হতে হবে।']);
        // Customers and their due payments
        $this->postJson('/api/v1/customers', ['name' => 'Rahim', 'customer_group_id' => 'nope'])->assertStatus(422)
            ->assertJsonPath('error.details.customer_group_id.0', 'কাস্টমার গ্রুপ একটি সঠিক UUID হতে হবে।');
        $this->postJson('/api/v1/customer-payments', [], $key())->assertStatus(422)
            ->assertJsonPath('error.details.method.0', 'পেমেন্টের মাধ্যম দিতে হবে।');
        // Expenses
        $this->postJson('/api/v1/expenses', [], $key())->assertStatus(422)
            ->assertJsonPath('error.details.expense_category_id.0', 'খরচের খাত দিতে হবে।');
        // Gift cards
        $this->postJson('/api/v1/gift-cards/vouchers', ['amount' => '50', 'reason' => 'Eid', 'expires_at' => 'soon'], $key())->assertStatus(422)
            ->assertJsonPath('error.details.expires_at.0', 'মেয়াদ শেষের তারিখ একটি সঠিক তারিখ হতে হবে।');
        // Web orders: staff orders (delivery address, shipping)
        $this->postJson('/api/v1/web-orders', [], $key())->assertStatus(422)
            ->assertJsonPath('error.details', fn (array $errors) => $errors['address.district_id'] === ['জেলা দিতে হবে।']
                && $errors['shipping_method_id'] === ['ডেলিভারি পদ্ধতি দিতে হবে।']);
        // Courier (COD) remittances
        $this->postJson('/api/v1/cod-remittances', [], $key())->assertStatus(422)
            ->assertJsonPath('error.details.fee_amount.0', 'চার্জ দিতে হবে।');
        // Web returns
        $this->getJson('/api/v1/web-order-returns?status=nope')->assertStatus(422)
            ->assertJsonPath('error.details.status.0', 'বেছে নেওয়া অবস্থা সঠিক নয়।');

        // The organization-scoped uniqueness rule speaks the user's language too.
        $this->postJson('/api/v1/customer-groups', ['name' => 'Wholesale'])->assertCreated();
        $this->postJson('/api/v1/customer-groups', ['name' => 'wholesale'])->assertStatus(422)
            ->assertJsonPath('error.details.name.0', 'এই নাম আগেই ব্যবহার হয়েছে।');

        // An English user still gets Laravel's words.
        $admin->forceFill(['locale' => 'en'])->save();
        $this->actingAsUser($admin);
        $this->postJson('/api/v1/customer-groups', ['name' => 'WHOLESALE'])->assertStatus(422)
            ->assertJsonPath('error.details.name.0', 'The name has already been taken.');
        $this->postJson('/api/v1/expenses', [], $key())->assertStatus(422)
            ->assertJsonPath('error.details.expense_category_id.0', 'The expense category id field is required.');
        $this->assertSame('en', App::getLocale());
    }

    /** BN2b: one field name per area of the stock side reads in Bangla. */
    public function test_the_stock_side_field_names_are_in_bangla(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $admin->forceFill(['locale' => 'bn'])->save();
        $this->actingAsUser($admin);
        $key = fn () => ['Idempotency-Key' => (string) Str::uuid()];

        // Products
        $this->postJson('/api/v1/products', [])->assertStatus(422)
            ->assertJsonPath('error.details.unit_id.0', 'একক দিতে হবে।');
        // Catalog (units)
        $this->postJson('/api/v1/units', ['name' => 'Box', 'code' => 'box', 'base_unit_id' => 'nope'])->assertStatus(422)
            ->assertJsonPath('error.details.base_unit_id.0', 'মূল একক একটি সঠিক UUID হতে হবে।');
        // Imports
        $this->postJson('/api/v1/imports', ['type' => 'products'], $key())->assertStatus(422)
            ->assertJsonPath('error.details.file.0', 'ফাইল দিতে হবে।');
        // Labels
        $this->getJson('/api/v1/products/labels?goods_receipt_id=nope')->assertStatus(422)
            ->assertJsonPath('error.details.goods_receipt_id.0', 'মাল গ্রহণ একটি সঠিক UUID হতে হবে।');
        // Inventory (transfers)
        $this->postJson('/api/v1/inventory/transfers', [], $key())->assertStatus(422)
            ->assertJsonPath('error.details.from_store_id.0', 'পাঠানোর স্টোর দিতে হবে।');
        // Purchasing (purchase orders, supplier payments)
        $this->postJson('/api/v1/purchasing/orders', [], $key())->assertStatus(422)
            ->assertJsonPath('error.details.supplier_id.0', 'সাপ্লায়ার দিতে হবে।')
            ->assertJsonPath('error.details.order_date.0', 'অর্ডারের তারিখ দিতে হবে।');
        $this->postJson('/api/v1/purchasing/payments', [], $key())->assertStatus(422)
            ->assertJsonPath('error.details.paid_on.0', 'পেমেন্টের তারিখ দিতে হবে।');
        // Suppliers
        $this->postJson('/api/v1/suppliers', ['name' => 'Karim Traders', 'payment_terms_days' => 'soon'])->assertStatus(422)
            ->assertJsonPath('error.details.payment_terms_days.0', 'বাকির মেয়াদ (দিন) একটি পূর্ণ সংখ্যা হতে হবে।');
        // Landed cost
        $this->postJson('/api/v1/purchasing/landed-cost-vouchers', [], $key())->assertStatus(422)
            ->assertJsonPath('error.details.voucher_date.0', 'ভাউচারের তারিখ দিতে হবে।');
        // Procurement (RFQs)
        $this->postJson('/api/v1/purchasing/rfqs', [], $key())->assertStatus(422)
            ->assertJsonPath('error.details.title.0', 'শিরোনাম দিতে হবে।');
        // Supply chain (demand events)
        $this->postJson('/api/v1/purchasing/demand-events', [], $key())->assertStatus(422)
            ->assertJsonPath('error.details.uplift_percent.0', 'চাহিদা বৃদ্ধি (%) দিতে হবে।');

        // `to` is an end date in list filters but an e-mail recipient on the supplier e-mails.
        App::setLocale('bn');
        $this->assertSame('প্রাপকের ইমেইল ঠিকানা সঠিক নয়।', Validator::make(['to' => 'nope'], ['to' => ['email']])->errors()->first('to'));
        $this->assertSame('শেষ তারিখ একটি সঠিক তারিখ হতে হবে।', Validator::make(['to' => 'nope'], ['to' => ['date']])->errors()->first('to'));
        App::setLocale('en');

        // An English user still gets Laravel's words.
        $admin->forceFill(['locale' => 'en'])->save();
        $this->actingAsUser($admin);
        $this->postJson('/api/v1/products', [])->assertStatus(422)
            ->assertJsonPath('error.details.unit_id.0', 'The unit id field is required.');
        $this->postJson('/api/v1/purchasing/orders', [], $key())->assertStatus(422)
            ->assertJsonPath('error.details.supplier_id.0', 'The supplier id field is required.');
        $this->assertSame('en', App::getLocale());
    }

    /** BN3a: one field name per area of the management pages reads in Bangla. */
    public function test_the_management_field_names_are_in_bangla(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $admin->forceFill(['locale' => 'bn'])->save();
        $this->actingAsUser($admin);
        $key = fn () => ['Idempotency-Key' => (string) Str::uuid()];

        // Reports (parameters) and accounting
        $this->getJson('/api/v1/reports/mushak_9_1')->assertStatus(422)
            ->assertJsonPath('error.details.month.0', 'মাস দিতে হবে।');
        $this->postJson('/api/v1/accounting/reconciliations', [], $key())->assertStatus(422)
            ->assertJsonPath('error.details.statement_date.0', 'স্টেটমেন্টের তারিখ দিতে হবে।');
        $this->postJson('/api/v1/accounting/journals', ['date' => '2026-11-01', 'memo' => 'Fix', 'lines' => [['account_id' => 'nope'], ['account_id' => 'nope']]], $key())
            ->assertStatus(422)->assertJsonPath('error.details', fn (array $errors) => $errors['lines.1.account_id'] === ['হিসাব একটি সঠিক UUID হতে হবে।']);
        // Payments
        $this->getJson('/api/v1/payments?cash_register_session_id=nope')->assertStatus(422)
            ->assertJsonPath('error.details.cash_register_session_id.0', 'রেজিস্টার সেশন একটি সঠিক UUID হতে হবে।');
        // Loyalty
        $this->putJson('/api/v1/loyalty/settings', ['points_per_spend' => 'many'])->assertStatus(422)
            ->assertJsonPath('error.details.points_per_spend.0', 'প্রতি কেনাকাটায় পয়েন্ট একটি পূর্ণ সংখ্যা হতে হবে।');
        // Promotions
        $this->postJson('/api/v1/promotions', [])->assertStatus(422)
            ->assertJsonPath('error.details.trigger.0', 'প্রয়োগের উপায় দিতে হবে।');
        // Organization (alert settings)
        $this->patchJson('/api/v1/settings/alerts', ['daily_summary_hour' => 'noon'])->assertStatus(422)
            ->assertJsonPath('error.details.daily_summary_hour.0', 'দৈনিক সারসংক্ষেপের সময় (ঘণ্টা) একটি পূর্ণ সংখ্যা হতে হবে।');
        // Branches
        $this->postJson('/api/v1/branches', ['code' => 'B2', 'name' => 'Uttara', 'allow_negative_stock' => 'maybe'])->assertStatus(422)
            ->assertJsonPath('error.details.allow_negative_stock.0', 'মাইনাস স্টকে বিক্রি হ্যাঁ অথবা না হতে হবে।');
        // Users and roles
        $this->postJson('/api/v1/users', ['name' => 'Karim', 'email' => 'karim@example.com', 'password' => 'Secret-pass-123', 'branch_ids' => []])
            ->assertStatus(422)->assertJsonPath('error.details.role_ids.0', 'রোল দিতে হবে।');
        $this->postJson('/api/v1/roles', ['name' => 'Supervisor'])->assertStatus(422)
            ->assertJsonPath('error.details.permissions.0', 'অনুমতি থাকতে হবে।');
        // Tills
        $this->postJson('/api/v1/pos/terminals', ['name' => 'Counter 2'])->assertStatus(422)
            ->assertJsonPath('error.details.store_id.0', 'স্টোর দিতে হবে।');
        // Notifications and the audit log
        $this->getJson('/api/v1/notifications?unread=maybe')->assertStatus(422)
            ->assertJsonPath('error.details.unread.0', 'শুধু না-পড়া হ্যাঁ অথবা না হতে হবে।');
        $this->getJson('/api/v1/audit-logs?subject_id=nope')->assertStatus(422)
            ->assertJsonPath('error.details.subject_id.0', 'বিষয় একটি সঠিক UUID হতে হবে।');
        // AI settings
        $this->patchJson('/api/v1/ai/settings', ['monthly_token_budget' => 'lots'])->assertStatus(422)
            ->assertJsonPath('error.details.monthly_token_budget.0', 'মাসিক টোকেন বাজেট একটি পূর্ণ সংখ্যা হতে হবে।');
        // SMS settings and templates (wildcard over the template events)
        $this->patchJson('/api/v1/sms/settings', ['templates' => ['due_reminder' => ['enabled' => 'maybe']]])->assertStatus(422)
            ->assertJsonPath('error.details', fn (array $errors) => $errors['templates.due_reminder.enabled'] === ['টেমপ্লেট চালু হ্যাঁ অথবা না হতে হবে।']);

        // Platform (system mail test): the recipient, not the end date of a filter.
        $platform = User::factory()->platformAdmin()->create();
        $platform->forceFill(['locale' => 'bn'])->save();
        $this->actingAsUser($platform);
        $this->postJson('/api/v1/platform/system/mail-test', [])->assertStatus(422)
            ->assertJsonPath('error.details.to.0', 'প্রাপকের ঠিকানা দিতে হবে।');

        // An English user still gets Laravel's words.
        $admin->forceFill(['locale' => 'en'])->save();
        $this->actingAsUser($admin);
        $this->postJson('/api/v1/promotions', [])->assertStatus(422)
            ->assertJsonPath('error.details.trigger.0', 'The trigger field is required.');
        $this->getJson('/api/v1/payments?cash_register_session_id=nope')->assertStatus(422)
            ->assertJsonPath('error.details.cash_register_session_id.0', 'The cash register session id field must be a valid UUID.');
        $this->assertSame('en', App::getLocale());
    }

    /** BN3b: one field name per area of the online-store admin reads in Bangla. */
    public function test_the_online_store_field_names_are_in_bangla(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $admin->forceFill(['locale' => 'bn'])->save();
        $this->actingAsUser($admin);
        $key = fn () => ['Idempotency-Key' => (string) Str::uuid()];

        // Store settings: cart reminders and the shop assistant
        $this->patchJson('/api/v1/storefront/settings', ['cart_reminder_after_hours' => 'soon', 'assistant' => ['daily_conversation_limit' => 'many']])
            ->assertStatus(422)
            ->assertJsonPath('error.details.cart_reminder_after_hours.0', 'কত ঘণ্টা পর কার্ট রিমাইন্ডার একটি পূর্ণ সংখ্যা হতে হবে।')
            ->assertJsonPath('error.details', fn (array $errors) => $errors['assistant.daily_conversation_limit'] === ['দৈনিক কথোপকথনের সীমা একটি পূর্ণ সংখ্যা হতে হবে।']);
        // Theme (draft settings)
        $this->putJson('/api/v1/storefront/theme/draft', ['revision' => 0, 'settings' => ['typography' => ['body_size' => 'big']]])->assertStatus(422)
            ->assertJsonPath('error.details', fn (array $errors) => $errors['settings.typography.body_size'][0] === 'লেখার আকার একটি পূর্ণ সংখ্যা হতে হবে।');
        // Homepage sections (a config item) and banners
        $this->postJson('/api/v1/storefront/homepage-sections', ['type' => 'features_strip', 'config' => ['items' => [['icon' => 'truck']]]])->assertStatus(422)
            ->assertJsonPath('error.details', fn (array $errors) => $errors['config.items.0.title'] === ['শিরোনাম দিতে হবে।']);
        $this->postJson('/api/v1/storefront/banners', [])->assertStatus(422)
            ->assertJsonPath('error.details.desktop_media_id.0', 'ডেস্কটপের ছবি দিতে হবে।');
        // A rule with its own message is translated whole (lang/bn.json), never half-Bangla.
        $this->postJson('/api/v1/storefront/banners', ['link_url' => 'javascript:alert(1)'])->assertStatus(422)
            ->assertJsonPath('error.details.link_url.0', fn (string $m) => str_ends_with($m, 'সাইটের একটি পাথ (যেমন /sale) অথবা http(s) লিংক হতে হবে।') && ! str_contains($m, 'must be'));
        // Menus and redirects
        $this->postJson('/api/v1/storefront/menus', ['name' => 'Main'])->assertStatus(422)
            ->assertJsonPath('error.details.location.0', 'মেনুর জায়গা দিতে হবে।');
        $this->postJson('/api/v1/storefront/redirects', [])->assertStatus(422)
            ->assertJsonPath('error.details.from_path.0', 'পুরনো ঠিকানা দিতে হবে।');
        // Festivals
        $this->postJson('/api/v1/storefront/festivals/eid-ul-fitr/setup', [])->assertStatus(422)
            ->assertJsonPath('error.details.year.0', 'বছর দিতে হবে।');
        // Online catalog: size guides and the AI writer
        $this->postJson('/api/v1/online-catalog/size-guides', ['name' => 'Shirts', 'title' => 'Shirt sizes'])->assertStatus(422)
            ->assertJsonPath('error.details.columns.0', 'কলাম দিতে হবে।');
        $this->postJson('/api/v1/online-catalog/ai/write', [])->assertStatus(422)
            ->assertJsonPath('error.details.subject.0', 'বিষয় দিতে হবে।');
        // Online payments
        $this->putJson('/api/v1/payment-gateways/cod', ['display_name' => ''])->assertStatus(422)
            ->assertJsonPath('error.details.display_name.0', 'দেখানোর নাম দিতে হবে।');
        // Shipping
        $this->postJson('/api/v1/shipping/zones', ['name' => 'Dhaka', 'district_ids' => 'all'])->assertStatus(422)
            ->assertJsonPath('error.details.district_ids.0', 'জেলা একটি তালিকা হতে হবে।');
        // Reviews
        $this->getJson('/api/v1/reviews?rating=five')->assertStatus(422)
            ->assertJsonPath('error.details.rating.0', 'রেটিং একটি পূর্ণ সংখ্যা হতে হবে।');
        // Bangla translations of store texts
        $this->postJson('/api/v1/cms/faq', ['question' => 'Delivery time?', 'answer_html' => '<p>2 days</p>', 'translations' => ['bn' => ['answer_html' => ['x']]]])
            ->assertStatus(422)->assertJsonPath('error.details', fn (array $errors) => $errors['translations.bn.answer_html'] === ['উত্তরের অনুবাদ লেখা (টেক্সট) হতে হবে।']);
        // Marketing: tracking, social posts, newsletters
        $this->patchJson('/api/v1/marketing/tracking', ['meta_capi_enabled' => 'maybe'])->assertStatus(422)
            ->assertJsonPath('error.details.meta_capi_enabled.0', 'Meta Conversions API হ্যাঁ অথবা না হতে হবে।');
        $this->postJson('/api/v1/social/posts', [], $key())->assertStatus(422)
            ->assertJsonPath('error.details.caption.0', 'ক্যাপশন দিতে হবে।');
        $this->postJson('/api/v1/newsletter/campaigns', [])->assertStatus(422)
            ->assertJsonPath('error.details.body.0', 'মূল লেখা দিতে হবে।');
        // Content (blog)
        $this->postJson('/api/v1/cms/blog-posts', ['slug' => 'eid-guide', 'title' => 'Eid guide', 'cover_media_id' => 'nope'])->assertStatus(422)
            ->assertJsonPath('error.details.cover_media_id.0', 'কভার ছবি একটি সঠিক UUID হতে হবে।');
        // Media
        $this->postJson('/api/v1/media', ['alt' => str_repeat('a', 201)])->assertStatus(422)
            ->assertJsonPath('error.details.alt.0', 'বিকল্প লেখা (alt) 200 অক্ষরের বেশি হতে পারবে না।');

        // An English user still gets Laravel's words.
        $admin->forceFill(['locale' => 'en'])->save();
        $this->actingAsUser($admin);
        $this->postJson('/api/v1/storefront/banners', [])->assertStatus(422)
            ->assertJsonPath('error.details.desktop_media_id.0', 'The desktop media id field is required.');
        $this->postJson('/api/v1/storefront/banners', ['link_url' => 'javascript:alert(1)'])->assertStatus(422)
            ->assertJsonPath('error.details.link_url.0', 'The link url must be a site path such as /sale or an http(s) URL.');
        $this->getJson('/api/v1/reviews?rating=five')->assertStatus(422)
            ->assertJsonPath('error.details.rating.0', 'The rating field must be an integer.');
        $this->assertSame('en', App::getLocale());
    }

    public function test_the_sign_in_routes_take_the_x_locale_header(): void
    {
        $this->postJson('/api/v1/auth/login', [], ['X-Locale' => 'bn'])->assertStatus(422)
            ->assertJsonPath('error.details.email.0', 'ইমেইল দিতে হবে।')
            ->assertJsonPath('error.details.password.0', 'পাসওয়ার্ড দিতে হবে।');
        $this->postJson('/api/v1/auth/forgot-password', ['email' => 'not-an-email'], ['X-Locale' => ' BN '])->assertStatus(422)
            ->assertJsonPath('error.details.email.0', 'ইমেইল একটি সঠিক ইমেইল ঠিকানা হতে হবে।');

        $this->postJson('/api/v1/auth/login', [])->assertStatus(422)
            ->assertJsonPath('error.details.email.0', 'The email field is required.');
        $this->postJson('/api/v1/auth/login', [], ['X-Locale' => 'fr'])->assertStatus(422)
            ->assertJsonPath('error.details.email.0', 'The email field is required.');
        $this->assertSame('en', App::getLocale());
    }

    public function test_the_storefront_is_unaffected(): void
    {
        ['admin' => $admin] = $this->openStore('Berry Kids', 'shop.example.test');
        $admin->forceFill(['locale' => 'bn'])->save();
        $this->actingAsUser($admin);

        // SF-01: the shopper's own `?lang=bn` does make these Bangla (ShopperMessageLanguageTest); the staff
        // user's language and X-Locale never do.
        $this->getJson('http://shop.example.test/api/v1/store/geo/districts?division=abc', ['X-Locale' => 'bn'])
            ->assertStatus(422)
            ->assertJsonPath('error.details.division.0', 'The division field must be an integer.');
        // BN3b: shopper requests whose field names now have a Bangla word for staff stay English.
        $this->getJson('http://shop.example.test/api/v1/store/products/red-saree/reviews?rating=five', ['X-Locale' => 'bn'])
            ->assertStatus(422)
            ->assertJsonPath('error.details.rating.0', 'The rating field must be an integer.');
        $this->postJson('http://shop.example.test/api/v1/store/newsletter', ['email' => 'not-an-email'], ['X-Locale' => 'bn'])
            ->assertStatus(422)
            ->assertJsonPath('error.details.email.0', 'The email field must be a valid email address.');
        $this->assertSame('en', App::getLocale());
    }

    public function test_jobs_run_in_the_default_locale_and_stored_text_does_not_change(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $admin->forceFill(['locale' => 'bn'])->save();
        $this->actingAsUser($admin);

        // A job the sync queue runs inside a request of a `bn` user still runs in English.
        App::setLocale('bn');
        self::$jobLocale = null;
        dispatch(function () {
            StaffLocaleTest::$jobLocale = App::getLocale();
        });
        $this->assertSame('en', self::$jobLocale);
        $this->assertSame('bn', App::getLocale());
        App::setLocale('en');

        // What a `bn` user writes is stored as it is written: audit rows keep codes and values.
        $this->putJson('/api/v1/profile/pin', ['current_password' => 'password1', 'pin' => '2580'])->assertNoContent();
        $this->patchJson('/api/v1/profile/locale', ['locale' => 'en'])->assertOk();
        $rows = AuditLog::query()->withoutGlobalScopes()->where('subject_id', $admin->id)
            // Both rows can share a timestamp: order by action (pin_set, then locale_changed).
            ->whereIn('action', ['user.pin_set', 'user.locale_changed'])->orderByDesc('action')->get();
        $this->assertSame(['user.pin_set', 'user.locale_changed'], $rows->pluck('action')->all());
        $this->assertSame(['changed' => false], $rows[0]->context);
        $this->assertSame([['locale' => 'bn'], ['locale' => 'en']], [$rows[1]->old_values, $rows[1]->new_values]);
        foreach ($rows as $row) {
            $this->assertFalse((bool) preg_match('/\p{Bengali}/u', (string) json_encode($row->getAttributes(), JSON_UNESCAPED_UNICODE)));
        }
        $this->assertSame('en', App::getLocale());
    }
}
