import { PageHeader } from '@/components/common/page-header'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { WriteOffSettingsCard } from '@/features/inventory/components/write-off-settings-card'
import { INVENTORY_TABS } from '@/features/inventory/sections'
import { ReplenishmentSettingsCard } from '@/features/supply-chain/components/replenishment-settings-card'
import { useT } from '@/i18n/use-i18n'

/** Inventory → Settings (organization-wide stock settings). */
export function InventorySettingsPage() {
  const t = useT()
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('supplyChain.inventorySettings.title')} description={t('supplyChain.inventorySettings.description')} />
      <SectionTabs tabs={INVENTORY_TABS} label={t('supplyChain.inventorySettings.sections')} />
      <div className="flex max-w-3xl flex-col gap-6">
        <ReplenishmentSettingsCard />
        <WriteOffSettingsCard />
      </div>
    </div>
  )
}
