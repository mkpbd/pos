import type { ReactNode } from 'react'
import { PageHeader } from '@/components/common/page-header'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { MARKETING_TABS } from '@/features/marketing/marketing'
import { useT } from '@/i18n/use-i18n'

export function MarketingHeader({ actions }: { actions?: ReactNode }) {
  const t = useT()
  return (
    <>
      <PageHeader title={t('marketing.title')} description={t('marketing.description')} actions={actions} />
      <SectionTabs tabs={MARKETING_TABS} label={t('marketing.sections')} />
    </>
  )
}
