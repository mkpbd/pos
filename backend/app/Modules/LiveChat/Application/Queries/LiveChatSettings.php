<?php

namespace App\Modules\LiveChat\Application\Queries;

use App\Modules\LiveChat\Application\Contracts\StoreLiveChat;
use App\Modules\LiveChat\Infrastructure\Models\LiveChatSetting;
use App\Modules\Shared\Application\Localization\LocaleContext;
use App\Modules\Shared\Application\Tenancy\TenantContext;

/**
 * LC1a: the current organization's live chat settings; off until they are saved.
 */
final class LiveChatSettings implements StoreLiveChat
{
    public function __construct(private readonly TenantContext $tenant) {}

    public function row(): LiveChatSetting
    {
        $organizationId = $this->tenant->requireOrganization();

        return LiveChatSetting::query()->where('organization_id', $organizationId)->first()
            ?? new LiveChatSetting(['organization_id' => $organizationId]);
    }

    public function current(string $locale): array
    {
        $row = $this->row();
        $greeting = $locale === LocaleContext::BN ? $row->greeting_bn : $row->greeting;

        return ['enabled' => $row->enabled, 'greeting' => $greeting];
    }
}
