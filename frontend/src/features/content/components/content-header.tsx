import type { ReactNode } from 'react'
import { PageHeader } from '@/components/common/page-header'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import type { SectionTab } from '@/features/inventory/sections'
import { useT } from '@/i18n/use-i18n'

/** Every tab names its permission: form submissions (B8b) are open to `forms.view` without `cms.manage`. */
const CONTENT_TABS: SectionTab[] = [
  { to: '/content/pages', label: 'nav.tab.content.pages', permission: 'cms.manage' },
  { to: '/content/blog', label: 'nav.tab.content.blog', permission: 'cms.manage' },
  { to: '/content/faq', label: 'nav.tab.content.faq', permission: 'cms.manage' },
  { to: '/content/messages', label: 'nav.tab.content.messages', permission: 'cms.manage' },
  { to: '/content/forms', label: 'nav.tab.content.forms', permission: 'forms.view' },
  { to: '/content/newsletter', label: 'nav.tab.newsletter', permission: 'cms.manage' },
]

export function ContentHeader({ actions }: { actions?: ReactNode }) {
  const t = useT()
  return (
    <>
      <PageHeader title={t('content.title')} description={t('content.description')} actions={actions} />
      <SectionTabs tabs={CONTENT_TABS} label={t('content.sections')} />
    </>
  )
}
