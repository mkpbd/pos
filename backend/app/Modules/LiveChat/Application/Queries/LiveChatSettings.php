<?php

namespace App\Modules\LiveChat\Application\Queries;

use App\Modules\LiveChat\Application\Contracts\StoreLiveChat;
use App\Modules\LiveChat\Domain\OpeningHours;
use App\Modules\LiveChat\Infrastructure\Models\LiveChatSetting;
use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Shared\Application\Localization\LocaleContext;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use Carbon\CarbonImmutable;

/**
 * LC1a: the current organization's live chat settings; off until they are saved.
 */
final class LiveChatSettings implements StoreLiveChat
{
    public function __construct(private readonly TenantContext $tenant, private readonly OrganizationDirectory $organizations) {}

    public function row(): LiveChatSetting
    {
        $organizationId = $this->tenant->requireOrganization();

        return LiveChatSetting::query()->where('organization_id', $organizationId)->first()
            ?? new LiveChatSetting(['organization_id' => $organizationId]);
    }

    public function current(string $locale): array
    {
        $row = $this->row();
        $bangla = $locale === LocaleContext::BN;

        return [
            'enabled' => $row->enabled,
            'greeting' => $bangla ? $row->greeting_bn : $row->greeting,
            'away_message' => $bangla ? $row->away_message_bn : $row->away_message,
        ] + $this->opening($row);
    }

    /** @return array{open: bool, opens_at: ?string} whether staff answer now, by the shop's opening hours */
    public function opening(?LiveChatSetting $row = null): array
    {
        $row ??= $this->row();
        $timezone = $row->hours === null ? 'UTC' : ($this->organizations->summary($this->tenant->requireOrganization())['timezone'] ?? 'UTC');

        return OpeningHours::at($row->hours, $timezone, CarbonImmutable::now());
    }
}
