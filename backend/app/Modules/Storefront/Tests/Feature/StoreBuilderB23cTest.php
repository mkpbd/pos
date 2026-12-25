<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Storefront\Domain\Builder\ElementRegistry;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * B23c: the cart and checkout store page templates — starters, their main parts (`cart_body`,
 * `checkout_body`: once, only in their own template, layout props), the safety rules (no custom
 * HTML, embeds, forms, global sections, A/B tests or background videos; the main part shows to
 * everyone) on save, publish, restore and in the page check, the public payload with the
 * standard-page fallback, and organization isolation.
 */
class StoreBuilderB23cTest extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    /** @var array<string, mixed> */
    private array $t;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('public');
        Storage::fake((string) config('media.disk'));
        $this->t = $this->openStore('Berry Kids', 'berry.test');
    }

    /**
     * @param  list<array<string, mixed>>  $elements
     * @param  array<string, mixed>  $section
     * @return array<string, mixed>
     */
    private static function page(array $elements, array $section = []): array
    {
        return ['schema_version' => 1, 'sections' => [$section + [
            'id' => 's_main', 'type' => 'section',
            'columns' => [['id' => 'c_main', 'width' => ['base' => 100], 'elements' => $elements]],
        ]]];
    }

    /**
     * @param  array<string, mixed>  $extra
     * @return array<string, mixed>
     */
    private static function cart(array $extra = []): array
    {
        return $extra + ['id' => 'e_cart', 'type' => 'cart_body', 'props' => []];
    }

    private function create(string $key, string $from = 'blank'): string
    {
        return $this->postJson(self::DOCS, ['kind' => 'page', 'key' => $key, 'title' => $key, 'from' => $from])->assertCreated()->json('data.id');
    }

    /**
     * @param  array<string, mixed>  $content
     */
    private function save(string $id, array $content): TestResponse
    {
        $revision = $this->getJson(self::DOCS."/{$id}")->assertOk()->json('data.draft_revision');

        return $this->putJson(self::DOCS."/{$id}/draft", ['revision' => $revision, 'content' => $content]);
    }

    /**
     * @return list<array{0: ?string, 1: ?string}>
     */
    private static function errors(TestResponse $response, bool $checkoutOnly = false): array
    {
        $errors = array_map(fn (array $e) => [$e['code'] ?? null, $e['node_id'] ?? null], $response->json('error.details.errors') ?? []);

        return $checkoutOnly ? array_values(array_filter($errors, fn (array $e) => str_starts_with((string) $e[0], 'CHECKOUT_'))) : $errors;
    }

    public function test_cart_and_checkout_start_from_their_starters_are_served_and_fall_back_to_the_standard_page(): void
    {
        $this->assertSame(['cart' => 'cart_body', 'checkout' => 'checkout_body'], array_intersect_key(ElementRegistry::TEMPLATE_CORE, ['cart' => 1, 'checkout' => 1]));
        $ids = [];
        foreach (['cart' => 'cart_body', 'checkout' => 'checkout_body'] as $template => $core) {
            $ids[$template] = $this->create("template:{$template}", 'starter');
            $document = $this->getJson(self::DOCS."/{$ids[$template]}")->assertOk()->json('data');
            $this->assertSame($template, $document['template']);
            $types = [];
            array_walk_recursive($document['content'], function ($value, $key) use (&$types) {
                if ($key === 'type') {
                    $types[] = $value;
                }
            });
            $this->assertSame(1, count(array_keys($types, $core, true)), $template);
            $this->assertSame([], array_values(array_intersect($types, ElementRegistry::SAFE_TEMPLATE_BLOCKED)), $template);
            // A clean starter: nothing for the page check to refuse.
            $check = $this->postJson(self::DOCS."/{$ids[$template]}/check")->assertOk()->json('data.issues');
            $this->assertSame([], array_values(array_filter($check, fn (array $i) => $i['severity'] === 'error')), $template);
        }
        $list = array_column($this->getJson(self::DOCS)->assertOk()->json('data'), null, 'key');
        $this->assertSame(['http://berry.test/cart?preview=draft', 'http://berry.test/checkout?preview=draft'], [$list['template:cart']['preview_url'], $list['template:checkout']['preview_url']]);
        $cartProps = $this->getJson(self::DOCS."/{$ids['cart']}")->json('data.content.sections.1.columns.0.elements.0.props');
        $this->assertEquals(['summary_position' => 'right', 'sticky_summary' => true, 'show_coupon' => true, 'show_continue' => true], $cartProps);
        $this->postJson(self::DOCS."/{$ids['cart']}/publish")->assertOk()->assertJsonPath('data.published.number', 1);

        // The shopper's store: the cart uses its design, the checkout the standard page.
        $this->asVisitor();
        $flags = $this->getJson('http://berry.test/api/v1/store/bootstrap')->assertOk()->json('data.builder.templates');
        $this->assertSame([true, false], [$flags['cart'], $flags['checkout']]);
        $payload = $this->getJson('http://berry.test/api/v1/store/builder/templates/cart')->assertOk()->json('data');
        $this->assertSame('template:cart', $payload['document']['key']);
        $this->assertSame('cart_body', $payload['sections'][1]['columns'][0]['elements'][0]['type']);
        $this->getJson('http://berry.test/api/v1/store/builder/templates/checkout')->assertNotFound()->assertJsonPath('error.code', 'PAGE_NOT_FOUND');

        // "Use the standard page" switches the cart back.
        $this->actingAsUser($this->t['admin']);
        $this->postJson(self::DOCS."/{$ids['cart']}/unpublish")->assertOk();
        $this->asVisitor();
        $this->getJson('http://berry.test/api/v1/store/builder/templates/cart')->assertNotFound();
        $this->assertFalse($this->getJson('http://berry.test/api/v1/store/bootstrap')->json('data.builder.templates.cart'));
    }

    /** OP1: an order page made of its own parts goes live only with "How to pay", and never carries an order. */
    public function test_an_order_page_made_of_parts_needs_how_to_pay_to_go_live(): void
    {
        $order = $this->create('template:order');
        $part = fn (string $type, array $props = []) => ['id' => 'e_'.$type, 'type' => $type, 'props' => $props];
        $lines = ['fields' => [['id' => 'f_help', 'label' => 'Questions? Call us.'], ['id' => 'phone', 'hidden' => true]]];

        $mixed = $this->save($order, self::page([$part('order_summary'), $part('order_payment')]))->assertUnprocessable();
        $this->assertSame([['ORDER_PARTS_MIXED', 'e_order_summary']], self::errors($mixed));

        $this->save($order, self::page([$part('order_heading'), $part('order_address', $lines)]))->assertOk();
        $this->postJson(self::DOCS."/{$order}/publish")->assertUnprocessable()->assertJsonPath('error.code', 'TEMPLATE_CORE_MISSING')->assertJsonPath('error.details.element', 'order_payment');

        $this->save($order, self::page([$part('order_heading'), $part('order_payment'), $part('order_address', $lines)]))->assertOk();
        $this->postJson(self::DOCS."/{$order}/publish")->assertOk();

        $this->asVisitor();
        $elements = $this->getJson('http://berry.test/api/v1/store/builder/templates/order')->assertOk()->json('data.sections.0.columns.0.elements');
        $this->assertSame(['order_heading', 'order_payment', 'order_address'], array_column($elements, 'type'));
        $this->assertSame(['id' => 'f_help', 'label' => 'Questions? Call us.', 'hidden' => false], array_replace(['id' => null, 'label' => null, 'hidden' => null], $elements[2]['props']['fields'][0]));
    }

    public function test_a_cart_made_of_parts_needs_its_products_and_the_checkout_button_to_go_live(): void
    {
        $cart = $this->create('template:cart');
        $part = fn (string $type, array $props = []) => ['id' => 'e_'.$type, 'type' => $type, 'props' => $props];

        $mixed = $this->save($cart, self::page([self::cart(), $part('cart_totals')]))->assertUnprocessable();
        $this->assertSame([['CART_PARTS_MIXED', 'e_cart']], self::errors($mixed));

        $this->save($cart, self::page([$part('cart_items'), $part('cart_totals')]))->assertOk();
        $this->postJson(self::DOCS."/{$cart}/publish")->assertUnprocessable()->assertJsonPath('error.code', 'TEMPLATE_CORE_MISSING')->assertJsonPath('error.details.element', 'cart_checkout');

        // The way on to the checkout shows to every shopper, on every device.
        $phonesOnly = [...$part('cart_checkout'), 'visibility' => ['desktop' => false, 'tablet' => true, 'mobile' => true]];
        $this->save($cart, self::page([$part('cart_items'), $phonesOnly]))->assertOk();
        $this->postJson(self::DOCS."/{$cart}/publish")->assertUnprocessable()->assertJsonPath('error.code', 'TEMPLATE_CORE_CONDITIONAL');

        $this->save($cart, self::page([$part('cart_items'), $part('cart_totals', ['title' => 'Your total']), $part('cart_checkout', ['label' => 'Order now'])]))->assertOk();
        $this->postJson(self::DOCS."/{$cart}/publish")->assertOk();

        $this->asVisitor();
        $elements = $this->getJson('http://berry.test/api/v1/store/builder/templates/cart')->assertOk()->json('data.sections.0.columns.0.elements');
        $this->assertSame(['cart_items', 'cart_totals', 'cart_checkout'], array_column($elements, 'type'));
        $this->assertSame('Order now', $elements[2]['props']['label']);
    }

    public function test_a_listing_page_made_of_parts_needs_its_products_to_go_live(): void
    {
        $category = $this->create('template:category');
        $part = fn (string $type, array $props = []) => ['id' => 'e_'.$type, 'type' => $type, 'props' => $props];
        $whole = ['id' => 'e_list', 'type' => 'product_listing', 'props' => ['scope' => 'current']];

        $mixed = $this->save($category, self::page([$whole, $part('listing_toolbar')]))->assertUnprocessable();
        $this->assertSame([['LISTING_PARTS_MIXED', 'e_list']], self::errors($mixed));
        // Another page's part has no place here, and a listing part none on the cart.
        $this->save($category, self::page([$part('listing_products'), $part('cart_totals')]))->assertUnprocessable();
        $this->save($this->create('template:cart'), self::page([self::cart(), $part('listing_header')]))->assertUnprocessable();

        $this->save($category, self::page([$part('listing_header'), $part('listing_filters')]))->assertOk();
        $this->postJson(self::DOCS."/{$category}/publish")->assertUnprocessable()->assertJsonPath('error.code', 'TEMPLATE_CORE_MISSING')->assertJsonPath('error.details.element', 'listing_products');

        $this->save($category, self::page([
            $part('listing_header', ['show_banner' => false]),
            $part('listing_filters', ['layout' => 'top']),
            $part('listing_toolbar', ['show_view' => false]),
            $part('listing_products', ['per_page' => 12, 'pagination' => 'load_more']),
        ]))->assertOk();
        $this->postJson(self::DOCS."/{$category}/publish")->assertOk();

        $this->asVisitor();
        $elements = $this->getJson('http://berry.test/api/v1/store/builder/templates/category')->assertOk()->json('data.sections.0.columns.0.elements');
        $this->assertSame(['listing_header', 'listing_filters', 'listing_toolbar', 'listing_products'], array_column($elements, 'type'));
        $this->assertFalse($elements[0]['props']['show_banner']);
        $this->assertSame('top', $elements[1]['props']['layout']);
        $this->assertEquals(['sort_default' => 'featured', 'per_page' => 12, 'columns' => ['desktop' => 3, 'tablet' => 3, 'mobile' => 2], 'pagination' => 'load_more'], $elements[3]['props']);
    }

    public function test_the_blog_post_and_not_found_pages_made_of_parts_need_their_main_part_to_go_live(): void
    {
        $post = $this->create('template:blog_post');
        $lost = $this->create('template:not_found');
        $part = fn (string $type, array $props = [], array $more = []) => ['id' => 'e_'.$type, 'type' => $type, 'props' => $props] + $more;

        $mixed = $this->save($post, self::page([['id' => 'e_post', 'type' => 'blog_post_body', 'props' => []], $part('post_share')]))->assertUnprocessable();
        $this->assertSame([['POST_PARTS_MIXED', 'e_post']], self::errors($mixed));
        $mixed = $this->save($lost, self::page([['id' => 'e_nf', 'type' => 'not_found_message', 'props' => []], $part('not_found_links')]))->assertUnprocessable();
        $this->assertSame([['NOT_FOUND_PARTS_MIXED', 'e_nf']], self::errors($mixed));
        // Each page's parts only on that page.
        $this->save($post, self::page([$part('post_content'), $part('not_found_search')]))->assertUnprocessable();
        $this->save($lost, self::page([$part('not_found_text'), $part('post_cover')]))->assertUnprocessable();

        $this->save($post, self::page([$part('post_header'), $part('post_share')]))->assertOk();
        $this->postJson(self::DOCS."/{$post}/publish")->assertUnprocessable()->assertJsonPath('error.code', 'TEMPLATE_CORE_MISSING')->assertJsonPath('error.details.element', 'post_content');
        $this->save($lost, self::page([$part('not_found_search'), $part('not_found_links')]))->assertOk();
        $this->postJson(self::DOCS."/{$lost}/publish")->assertUnprocessable()->assertJsonPath('error.code', 'TEMPLATE_CORE_MISSING')->assertJsonPath('error.details.element', 'not_found_text');

        $this->save($post, self::page([$part('post_header', ['show_meta' => false]), $part('post_content'), $part('post_related', ['title' => 'Keep reading'])]))->assertOk();
        $this->postJson(self::DOCS."/{$post}/publish")->assertOk();
        $this->save($lost, self::page([$part('not_found_text', ['heading' => 'Lost?', 'show_code' => false]), $part('not_found_links', ['shop_label' => 'See everything', 'show_home' => false])]))->assertOk();
        $this->postJson(self::DOCS."/{$lost}/publish")->assertOk();

        $this->asVisitor();
        $elements = $this->getJson('http://berry.test/api/v1/store/builder/templates/blog_post')->assertOk()->json('data.sections.0.columns.0.elements');
        $this->assertSame(['post_header', 'post_content', 'post_related'], array_column($elements, 'type'));
        $this->assertEquals(['show_breadcrumbs' => true, 'show_category' => true, 'show_title' => true, 'show_meta' => false], $elements[0]['props']);
        $this->assertSame('Keep reading', $elements[2]['props']['title']);
        $elements = $this->getJson('http://berry.test/api/v1/store/builder/templates/not_found')->assertOk()->json('data.sections.0.columns.0.elements');
        $this->assertSame(['not_found_text', 'not_found_links'], array_column($elements, 'type'));
        $this->assertEquals(['show_code' => false, 'heading' => 'Lost?', 'text' => ''], $elements[0]['props']);
        $this->assertEquals(['show_shop' => true, 'shop_label' => 'See everything', 'show_home' => false, 'home_label' => ''], $elements[1]['props']);
    }

    public function test_the_main_part_is_held_once_only_in_its_own_template_with_layout_props(): void
    {
        $cart = $this->create('template:cart');
        $checkout = $this->create('template:checkout');

        $this->assertSame([['TEMPLATE_CORE_DUPLICATE', 'e_cart2']], self::errors($this->save($cart, self::page([self::cart(), self::cart(['id' => 'e_cart2'])]))->assertUnprocessable()));
        $this->assertSame([['ELEMENT_NOT_ALLOWED', 'e_co']], self::errors($this->save($cart, self::page([self::cart(), ['id' => 'e_co', 'type' => 'checkout_body']]))->assertUnprocessable()));
        $this->assertSame([['ELEMENT_NOT_ALLOWED', 'e_cart']], self::errors($this->save($checkout, self::page([self::cart()]))->assertUnprocessable()));
        $this->assertSame([['ELEMENT_NOT_ALLOWED', 'e_cart']], self::errors($this->save($this->create('template:shop'), self::page([self::cart()]))->assertUnprocessable()));
        $this->assertSame([['ELEMENT_NOT_ALLOWED', 'e_cart']], self::errors($this->save($this->create('landing:sale'), self::page([self::cart()]))->assertUnprocessable()));

        // Layout props: checked, unknown keys dropped.
        $bad = $this->save($cart, self::page([self::cart(['props' => ['summary_position' => 'top', 'show_coupon' => 'no']])]))->assertUnprocessable();
        $this->assertSame(['sections.0.columns.0.elements.0.props.summary_position', 'sections.0.columns.0.elements.0.props.show_coupon'], array_column($bad->json('error.details.errors'), 'path'));
        $saved = $this->save($cart, self::page([self::cart(['props' => ['summary_position' => 'left', 'sticky_summary' => false, 'show_coupon' => false, 'show_continue' => false, 'extra' => 1]])]))
            ->assertOk()->json('data.content.sections.0.columns.0.elements.0.props');
        $this->assertEquals(['summary_position' => 'left', 'sticky_summary' => false, 'show_coupon' => false, 'show_continue' => false], $saved);
        $saved = $this->save($checkout, self::page([['id' => 'e_co', 'type' => 'checkout_body', 'props' => ['summary_position' => 'left', 'show_coupon' => false]]]))
            ->assertOk()->json('data.content.sections.0.columns.0.elements.0.props');
        $look = ['delivery_style' => 'cards', 'payment_style' => 'cards', 'section_style' => 'filled', 'show_icons' => false, 'accent_color' => null];
        // CX2: the helpers around the form (all shown, the note closed, when not chosen).
        $parts = ['show_steps' => true, 'show_coupon' => true, 'show_edit_cart' => true, 'show_trust' => true, 'trust_text' => '', 'notes_open' => false, 'mobile_bar' => true];
        // CF3: the boxes and inputs as before when not chosen.
        $parts += ['card_radius' => 'theme', 'card_shadow' => false, 'card_color' => null, 'input_style' => 'outlined', 'label_style' => 'above'];
        $this->assertEquals(['summary_position' => 'left', 'sticky_summary' => true, ...$look, ...$parts, 'show_coupon' => false], $saved);

        // How the delivery and payment choices look: checked like the layout.
        $look = ['delivery_style' => 'grid', 'payment_style' => 'list', 'section_style' => 'outlined', 'show_icons' => true, 'accent_color' => 'theme:primary'];
        $saved = $this->save($checkout, self::page([['id' => 'e_co', 'type' => 'checkout_body', 'props' => $look]]))->assertOk()->json('data.content.sections.0.columns.0.elements.0.props');
        $this->assertEquals(['summary_position' => 'right', 'sticky_summary' => true, ...$look, ...$parts], $saved);

        // CX2: each helper can be switched off, and the line under the button has the store's words.
        $own = ['show_steps' => false, 'show_coupon' => false, 'show_edit_cart' => false, 'show_trust' => true, 'trust_text' => 'Paid safely, delivered fast.', 'notes_open' => true, 'mobile_bar' => false];
        $saved = $this->save($checkout, self::page([['id' => 'e_co', 'type' => 'checkout_body', 'props' => $own]]))->assertOk()->json('data.content.sections.0.columns.0.elements.0.props');
        $this->assertEquals([...$own], array_intersect_key($saved, $own));
        $bad = $this->save($checkout, self::page([['id' => 'e_co', 'type' => 'checkout_body', 'props' => ['show_steps' => 'no', 'trust_text' => str_repeat('a', 161), 'mobile_bar' => 1]]]))->assertUnprocessable();
        $this->assertSame(
            array_map(fn (string $key) => "sections.0.columns.0.elements.0.props.{$key}", ['show_steps', 'trust_text', 'mobile_bar']),
            array_column($bad->json('error.details.errors'), 'path'),
        );
        $bad = $this->save($checkout, self::page([['id' => 'e_co', 'type' => 'checkout_body', 'props' => ['delivery_style' => 'table', 'section_style' => 'none', 'show_icons' => 'yes', 'accent_color' => 'red;}']]]))->assertUnprocessable();
        $this->assertSame(
            array_map(fn (string $key) => "sections.0.columns.0.elements.0.props.{$key}", ['delivery_style', 'section_style', 'show_icons', 'accent_color']),
            array_column($bad->json('error.details.errors'), 'path'),
        );

        // CF3: the boxes' corners, shadow and colour, the input boxes and the names inside them.
        $cards = ['card_radius' => 'large', 'card_shadow' => true, 'card_color' => '#fff7ed', 'input_style' => 'underline', 'label_style' => 'inside'];
        $saved = $this->save($checkout, self::page([['id' => 'e_co', 'type' => 'checkout_body', 'props' => $cards]]))->assertOk()->json('data.content.sections.0.columns.0.elements.0.props');
        $this->assertEquals($cards, array_intersect_key($saved, $cards));
        $bad = $this->save($checkout, self::page([['id' => 'e_co', 'type' => 'checkout_body', 'props' => ['card_radius' => 'huge', 'card_shadow' => 'yes', 'card_color' => 'red', 'input_style' => 'boxed', 'label_style' => 'left']]]))->assertUnprocessable();
        $this->assertSame(
            array_map(fn (string $key) => "sections.0.columns.0.elements.0.props.{$key}", ['card_radius', 'card_shadow', 'card_color', 'input_style', 'label_style']),
            array_column($bad->json('error.details.errors'), 'path'),
        );

        // Without its main part a checkout design can't go live.
        $this->save($checkout, self::page([['id' => 'e_title', 'type' => 'heading', 'props' => ['text' => 'Checkout', 'level' => 1]]]))->assertOk();
        $this->postJson(self::DOCS."/{$checkout}/publish")->assertUnprocessable()->assertJsonPath('error.code', 'TEMPLATE_CORE_MISSING')
            ->assertJsonPath('error.details.element', 'checkout_body');
    }

    public function test_cart_and_checkout_refuse_code_embeds_forms_globals_and_ab_tests(): void
    {
        $global = $this->postJson(self::DOCS, ['kind' => 'global', 'title' => 'Promo', 'context' => 'page'])->assertCreated()->json('data.id');
        $unsafe = [
            ['id' => 'e_html', 'type' => 'custom_html', 'props' => ['html' => '<p>Hi</p>']],
            ['id' => 'e_video', 'type' => 'video', 'props' => ['url' => 'https://youtu.be/dQw4w9WgXcQ']],
            ['id' => 'e_map', 'type' => 'map', 'props' => ['query' => 'Dhanmondi, Dhaka']],
            ['id' => 'e_form', 'type' => 'form'],
            ['id' => 'e_order', 'type' => 'order_form'],
            ['id' => 'e_news', 'type' => 'newsletter_form'],
            ['id' => 'e_row', 'type' => 'inner_row', 'columns' => [['id' => 'c_in', 'width' => ['base' => 100], 'elements' => [['id' => 'e_deep', 'type' => 'custom_html', 'props' => ['html' => '<p>x</p>']]]]]],
        ];
        foreach (['cart' => self::cart(), 'checkout' => ['id' => 'e_cart', 'type' => 'checkout_body']] as $template => $core) {
            $id = $this->create("template:{$template}");
            $response = $this->save($id, self::page([$core, ...$unsafe]))->assertUnprocessable()->assertJsonPath('error.code', 'DOCUMENT_INVALID');
            $this->assertSame([
                ['CHECKOUT_ELEMENT_NOT_ALLOWED', 'e_html'], ['CHECKOUT_ELEMENT_NOT_ALLOWED', 'e_video'], ['CHECKOUT_ELEMENT_NOT_ALLOWED', 'e_map'],
                ['CHECKOUT_ELEMENT_NOT_ALLOWED', 'e_form'], ['CHECKOUT_ELEMENT_NOT_ALLOWED', 'e_order'], ['CHECKOUT_ELEMENT_NOT_ALLOWED', 'e_news'],
                ['CHECKOUT_ELEMENT_NOT_ALLOWED', 'e_deep'],
            ], self::errors($response, true), $template);
            $first = array_values(array_filter($response->json('error.details.errors'), fn (array $e) => ($e['code'] ?? null) === 'CHECKOUT_ELEMENT_NOT_ALLOWED'))[0];
            $this->assertStringContainsString("cannot be used on the {$template} page", $first['message']);

            // A global section, a background video, an A/B test.
            $withGlobal = self::page([$core]);
            $withGlobal['sections'][] = ['id' => 's_global', 'type' => 'global_section', 'ref' => $global];
            $this->assertSame([['CHECKOUT_GLOBAL_NOT_ALLOWED', 's_global']], self::errors($this->save($id, $withGlobal)->assertUnprocessable()));
            $video = self::page([$core], ['style' => ['base' => ['background' => ['type' => 'none', 'video' => ['url' => 'https://youtu.be/dQw4w9WgXcQ']]]]]);
            $this->assertSame([['CHECKOUT_EMBED_NOT_ALLOWED', 's_main']], self::errors($this->save($id, $video)->assertUnprocessable()));
            $ab = self::page([$core], ['experiment' => ['id' => 'x_top', 'arm' => 'A']]);
            $ab['sections'][] = ['id' => 's_b', 'type' => 'section', 'experiment' => ['id' => 'x_top', 'arm' => 'B'], 'columns' => [['id' => 'c_b', 'width' => ['base' => 100], 'elements' => []]]];
            $ab['experiments'] = [['id' => 'x_top', 'name' => 'Top', 'goal' => 'orders', 'split' => 50]];
            $this->assertSame([['CHECKOUT_EXPERIMENT_NOT_ALLOWED', null]], self::errors($this->save($id, $ab)->assertUnprocessable(), true));

            // The main part must show to everyone: saved, flagged by the page check, refused on publish.
            $this->save($id, self::page([$core + ['audience' => ['rules' => [['kind' => 'language', 'in' => ['bn']]]]]]))->assertOk();
            $issues = array_column($this->postJson(self::DOCS."/{$id}/check")->assertOk()->json('data.issues'), null, 'code');
            $this->assertSame(['error', 'e_cart'], [$issues['TEMPLATE_CORE_CONDITIONAL']['severity'], $issues['TEMPLATE_CORE_CONDITIONAL']['node_id']]);
            $this->postJson(self::DOCS."/{$id}/publish")->assertUnprocessable()->assertJsonPath('error.code', 'TEMPLATE_CORE_CONDITIONAL');
            $this->save($id, self::page([$core], ['visibility' => ['desktop' => true, 'tablet' => true, 'mobile' => false]]))->assertOk();
            $this->postJson(self::DOCS."/{$id}/publish")->assertUnprocessable()->assertJsonPath('error.code', 'TEMPLATE_CORE_CONDITIONAL');
            $this->save($id, self::page([$core]))->assertOk();
            $this->postJson(self::DOCS."/{$id}/publish")->assertOk();
        }

        // Custom HTML stays possible on the other store pages.
        $shop = $this->create('template:shop');
        $this->save($shop, self::page([['id' => 'e_list', 'type' => 'product_listing', 'props' => ['scope' => 'current']], $unsafe[0], $unsafe[6]]))->assertOk();
    }

    public function test_restoring_a_version_rechecks_the_cart_and_checkout_rules(): void
    {
        $cart = $this->create('template:cart', 'starter');
        $this->postJson(self::DOCS."/{$cart}/publish")->assertOk();
        $version = $this->getJson(self::DOCS."/{$cart}/versions")->assertOk()->json('data.0.id');
        // A version from before these rules (or tampered with) holding custom HTML and a global.
        $content = self::page([self::cart(), ['id' => 'e_html', 'type' => 'custom_html', 'props' => ['html' => '<p>x</p>']]]);
        $content['sections'][] = ['id' => 's_global', 'type' => 'global_section', 'ref' => '0b9a7f2e-6c1d-4e8a-9f3b-2d5c7e1a4b6f', 'hidden' => false, 'schedule' => null];
        DB::table('builder_versions')->where('id', $version)->update(['content' => json_encode($content)]);
        $revision = $this->getJson(self::DOCS."/{$cart}")->json('data.draft_revision');

        $response = $this->postJson(self::DOCS."/{$cart}/versions/{$version}/restore")->assertUnprocessable()->assertJsonPath('error.code', 'DOCUMENT_INVALID');
        $this->assertSame([['CHECKOUT_ELEMENT_NOT_ALLOWED', 'e_html'], ['CHECKOUT_GLOBAL_NOT_ALLOWED', 's_global']], self::errors($response));
        $this->assertSame($revision, $this->getJson(self::DOCS."/{$cart}")->json('data.draft_revision'));
        $this->assertDatabaseMissing('audit_logs', ['action' => 'storefront.builder_restored']);

        // Other store pages restore such a version as before.
        $shop = $this->create('template:shop', 'starter');
        $this->postJson(self::DOCS."/{$shop}/publish")->assertOk();
        $shopVersion = $this->getJson(self::DOCS."/{$shop}/versions")->json('data.0.id');
        $this->postJson(self::DOCS."/{$shop}/versions/{$shopVersion}/restore")->assertOk();
    }

    public function test_cart_and_checkout_designs_stay_in_their_organization(): void
    {
        $cart = $this->create('template:cart', 'starter');
        $this->postJson(self::DOCS."/{$cart}/publish")->assertOk();

        $other = $this->openStore('Tiny Shop', 'tiny.test');
        $this->getJson(self::DOCS."/{$cart}")->assertNotFound();
        $this->postJson(self::DOCS."/{$cart}/unpublish")->assertNotFound();
        $this->putJson(self::DOCS."/{$cart}/draft", ['revision' => 1, 'content' => self::page([self::cart()])])->assertNotFound();
        // Their own cart design is separate (the key is free in their store).
        $theirs = $this->create('template:cart');
        $this->assertNotSame($cart, $theirs);
        $this->assertSame(['template:cart'], array_values(array_filter(array_column($this->getJson(self::DOCS)->json('data'), 'key'), fn (string $k) => str_starts_with($k, 'template:'))));
        $this->assertNotSame($this->t['organization']->id, $other['organization']->id);

        $this->asVisitor();
        $this->getJson('http://tiny.test/api/v1/store/builder/templates/cart')->assertNotFound();
        $this->assertFalse($this->getJson('http://tiny.test/api/v1/store/bootstrap')->json('data.builder.templates.cart'));
        $this->getJson('http://berry.test/api/v1/store/builder/templates/cart')->assertOk()->assertJsonPath('data.document.key', 'template:cart');
    }
}
