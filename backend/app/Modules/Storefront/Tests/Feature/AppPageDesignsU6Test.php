<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Storefront\Domain\Builder\AppPages;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * U6: settings nobody may lose anything of (organization, profile, webhooks, tills, payment
 * methods). Their pieces are `protected`: a design names, moves and styles them, whatever it holds.
 */
class AppPageDesignsU6Test extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    /** @return array<string, array{string, string, string}> page, one of its parts, one of that part's fields */
    public static function pages(): array
    {
        return [
            'organization' => ['organization', 'security', 'two_factor_policy'],
            'profile' => ['profile', 'password', 'current_password'],
            'webhooks' => ['settings.webhooks', 'endpoints', 'new_secret'],
            'tills' => ['settings.tills', 'tills', 'revoke'],
            'payment methods' => ['storefront.payments', 'methods', 'account_number'],
        ];
    }

    #[DataProvider('pages')]
    public function test_nothing_of_a_protected_setting_can_be_left_out_or_hidden(string $page, string $part, string $field): void
    {
        $this->openStore('Berry Kids', 'berry.test');
        $created = $this->postJson(self::DOCS, ['kind' => 'app', 'key' => "app:{$page}", 'title' => 'Settings', 'from' => 'starter'])->assertCreated()->json('data');
        $url = self::DOCS."/{$created['id']}";
        $this->postJson("{$url}/publish")->assertOk();
        $this->assertArrayHasKey("{$page}:{$part}", AppPages::requiredParts($page));

        $starter = $this->getJson($url)->json('data.content');
        $save = fn (callable $change) => $this->putJson("{$url}/draft", ['revision' => $this->getJson($url)->json('data.draft_revision'), 'content' => $this->changed($starter, "{$page}:{$part}", $change)]);
        $withField = fn (array $more) => fn (array $element) => array_replace_recursive($element, ['props' => ['fields' => array_map(fn (array $one) => $one['id'] === $field ? $more + $one : $one, $element['props']['fields'])]]);

        // It takes other words; it cannot be hidden.
        $save($withField(['label' => 'Our words']))->assertOk();
        $this->postJson("{$url}/publish")->assertOk();
        $refused = $save($withField(['hidden' => true]))->assertUnprocessable()->json('error.details.errors');
        $this->assertStringContainsString('cannot be hidden: the page needs it', json_encode($refused));

        // Without the part, or with the part hidden on a phone, the design does not go live.
        $save(fn () => null)->assertOk();
        $this->postJson("{$url}/publish")->assertUnprocessable()->assertJsonPath('error.code', 'APP_PART_MISSING')->assertJsonPath('error.details.part', "{$page}:{$part}");
        $save(fn (array $element) => ['visibility' => ['desktop' => true, 'tablet' => true, 'mobile' => false]] + $element)->assertOk();
        $this->postJson("{$url}/publish")->assertUnprocessable()->assertJsonPath('error.code', 'APP_PART_CONDITIONAL');
    }

    /**
     * The design with one part changed, also one that stands in a column of a row; null takes it out.
     *
     * @param  array<string, mixed>  $node  the design, a section, a row or a column
     * @param  callable(array<string, mixed>): (array<string, mixed>|null)  $change
     * @return array<string, mixed>
     */
    private function changed(array $node, string $part, callable $change): array
    {
        foreach (['sections', 'columns', 'elements'] as $inner) {
            if (isset($node[$inner])) {
                $node[$inner] = array_values(array_filter(array_map(
                    fn (array $one) => ($one['props']['part'] ?? null) === $part ? $change($one) : $this->changed($one, $part, $change),
                    $node[$inner],
                )));
            }
        }

        return $node;
    }
}
