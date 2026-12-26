import { PageHeader } from '@/components/common/page-header'
import { PageLayout, PagePart } from '@/components/common/page-part'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { PURCHASING_TABS } from '@/features/inventory/sections'
import { ApprovalSettingsCard } from '@/features/procurement/components/approval-settings-card'
import { BranchLimitsCard } from '@/features/procurement/components/branch-limits-card'
import { useT } from '@/i18n/use-i18n'

/** Purchasing → Settings (organization-wide purchasing settings). */
export function PurchasingSettingsPage() {
  const t = useT()
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('procurement.page.title')} description={t('procurement.settings.pageDescription')} />
      <SectionTabs tabs={PURCHASING_TABS} label={t('procurement.page.sections')} />
      <PageLayout className="flex max-w-3xl flex-col gap-6">
        <PagePart id="approval"><ApprovalSettingsCard /></PagePart>
        <PagePart id="branch_limits"><BranchLimitsCard /></PagePart>
      </PageLayout>
    </div>
  )
}
