import { useSearchParams } from 'react-router'
import { PageHeader } from '@/components/common/page-header'
import { InDesignOrder, PageItem, PagePanel, PagePart } from '@/components/common/page-part'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { AI_PERMISSIONS } from '@/features/ai/api'
import { AskPanel } from '@/features/ai/components/ask-panel'
import { BusinessInsights } from '@/features/ai/components/business-insights'
import { CustomerInsights } from '@/features/ai/components/customer-insights'
import { useCan } from '@/features/auth/use-auth'
import { useT } from '@/i18n/use-i18n'

type TabKey = 'ask' | 'business' | 'customers'

const TABS: { key: TabKey; permission: string }[] = [
  { key: 'ask', permission: AI_PERMISSIONS.ask },
  { key: 'business', permission: AI_PERMISSIONS.insights },
  { key: 'customers', permission: AI_PERMISSIONS.insights },
]

/** /ai — Ask AI (ai.ask), business and customer insights (ai.insights). The tab lives in the address. */
export function AiInsightsPage() {
  const can = useCan()
  const t = useT()
  const [search, setSearch] = useSearchParams()
  const tabs = TABS.filter((tab) => can(tab.permission))
  const requested = search.get('tab')
  const active = tabs.find((tab) => tab.key === requested)?.key ?? tabs[0]?.key ?? 'ask'

  const select = (key: string) => {
    const next = new URLSearchParams(search)
    next.set('tab', key)
    setSearch(next, { replace: true })
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('ai.title')} description={t('ai.description')} />
      <Tabs value={active} onValueChange={select}>
        {tabs.length > 1 && (
          <PagePart id="tabs">
            <TabsList aria-label={t('ai.tabs')} className="max-w-full overflow-x-auto">
              <InDesignOrder>
                {tabs.map((tab) => <PageItem key={tab.key} id={tab.key}>{(words) => <TabsTrigger value={tab.key}>{words(t(`ai.tab.${tab.key}`))}</TabsTrigger>}</PageItem>)}
              </InDesignOrder>
            </TabsList>
          </PagePart>
        )}
        {tabs.map((tab) => (
          // Ask stays mounted so the last answer survives a look at the other tabs.
          <TabsContent key={tab.key} value={tab.key} className="pt-3 data-[state=inactive]:hidden" forceMount={tab.key === 'ask' ? true : undefined}>
            {tab.key === 'ask' ? <PagePanel hidden={active !== 'ask'}><AskPanel /></PagePanel> : tab.key === 'business' ? <BusinessInsights /> : <CustomerInsights />}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  )
}
