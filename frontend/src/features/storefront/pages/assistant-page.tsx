import { useId, useState } from 'react'
import { BotOffIcon, ClockIcon } from 'lucide-react'
import { InDesignOrder, PageItem, PageLayout, PagePart } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/features/auth/use-auth'
import { aiSwitchedOn } from '@/features/online-catalog/ai-help/model'
import { defaultReportRange } from '@/features/promotions/report'
import { useStorefrontSettingsQuery } from '@/features/storefront/api'
import { AssistantConversations } from '@/features/storefront/assistant/conversations'
import { KEPT_DAYS } from '@/features/storefront/assistant/model'
import { AssistantSettingsCard } from '@/features/storefront/assistant/settings-card'
import { AssistantSummaryCards } from '@/features/storefront/assistant/summary'
import { StorefrontHeader } from '@/features/storefront/components/storefront-header'
import { useT } from '@/i18n/use-i18n'

/*
 * Online store → Assistant (AI2b, /storefront/assistant; storefront.manage): the shopper support
 * assistant's settings, a summary and the chats shoppers had with it. Shown only while AI is on
 * for the organization (the route is guarded by storefront.manage; the tab also checks AI).
 */
export function AssistantPage() {
  const t = useT()
  const me = useAuth()
  const aiOn = aiSwitchedOn(me)

  return (
    <div className="flex flex-col gap-6">
      <StorefrontHeader />
      {!aiOn ? (
        <PagePart id="settings">
          <div role="note" className="flex gap-3 rounded-lg border border-dashed p-4 text-sm">
            <BotOffIcon className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
            <div className="flex flex-col gap-1">
              <p className="font-medium">{t('storeAssistant.aiOff.title')}</p>
              <p className="text-muted-foreground">{t('storeAssistant.aiOff.body')}</p>
            </div>
          </div>
        </PagePart>
      ) : (
        <AssistantContent timeZone={me?.organization?.timezone ?? undefined} />
      )}
    </div>
  )
}

function AssistantContent({ timeZone }: { timeZone: string | undefined }) {
  const t = useT()
  const id = useId()
  const settings = useStorefrontSettingsQuery()
  const [initial] = useState(() => defaultReportRange(timeZone))
  const [range, setRange] = useState(initial)
  const changed = range.from !== initial.from || range.to !== initial.to

  return (
    <>
      <PagePart id="intro">
        <div className="flex flex-col gap-1">
          <PageItem id="title">{(words) => <h2 className="text-lg font-semibold">{words(t('storeAssistant.title'))}</h2>}</PageItem>
          <PageItem id="text">{(words) => <p className="text-sm text-muted-foreground">{words(t('storeAssistant.intro'))}</p>}</PageItem>
        </div>
      </PagePart>

      <PagePart id="settings">
        {settings.isPending ? (
          <LoadingState rows={4} label={t('storeAssistant.settingsLoading')} />
        ) : settings.isError ? (
          <ErrorState error={settings.error} onRetry={() => settings.refetch()} title={t('storeAssistant.settingsLoadFailed')} />
        ) : (
          <AssistantSettingsCard key={settings.data.updated_at ?? 'new'} settings={settings.data} />
        )}
      </PagePart>

      <PageLayout className="flex flex-col gap-4">
        <PagePart id="dates">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <PageItem id="title">{(words) => <h2 className="text-lg font-semibold">{words(t('storeAssistant.asked.title'))}</h2>}</PageItem>
              <PageItem id="kept">
                {(words) => (
                  <p role="note" className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    <ClockIcon className="size-4 shrink-0" aria-hidden />
                    {words(t('storeAssistant.asked.kept', { days: KEPT_DAYS }))}
                  </p>
                )}
              </PageItem>
            </div>
            <fieldset className="flex flex-wrap items-end gap-2">
              <legend className="sr-only">{t('storeAssistant.range.legend')}</legend>
              <InDesignOrder>
                <PageItem id="from">
                  {(words) => (
                    <div className="flex flex-col gap-1">
                      <Label htmlFor={`${id}-from`}>{words(t('storeAssistant.range.from'))}</Label>
                      <Input id={`${id}-from`} type="date" className="w-40" value={range.from} max={range.to || undefined} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} />
                    </div>
                  )}
                </PageItem>
                <PageItem id="to">
                  {(words) => (
                    <div className="flex flex-col gap-1">
                      <Label htmlFor={`${id}-to`}>{words(t('storeAssistant.range.to'))}</Label>
                      <Input id={`${id}-to`} type="date" className="w-40" value={range.to} min={range.from || undefined} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} />
                    </div>
                  )}
                </PageItem>
                {changed && <PageItem id="reset">{(words) => <Button variant="ghost" onClick={() => setRange(initial)}>{words(t('storeAssistant.range.reset', { days: KEPT_DAYS }))}</Button>}</PageItem>}
              </InDesignOrder>
            </fieldset>
          </div>
        </PagePart>
        <PagePart id="summary"><AssistantSummaryCards range={range} /></PagePart>
        <PagePart id="chats"><AssistantConversations range={range} timeZone={timeZone} /></PagePart>
      </PageLayout>
    </>
  )
}
