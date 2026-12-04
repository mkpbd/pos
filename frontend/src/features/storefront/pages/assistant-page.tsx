import { useId, useState } from 'react'
import { BotOffIcon, ClockIcon } from 'lucide-react'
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
        <div role="note" className="flex gap-3 rounded-lg border border-dashed p-4 text-sm">
          <BotOffIcon className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
          <div className="flex flex-col gap-1">
            <p className="font-medium">{t('storeAssistant.aiOff.title')}</p>
            <p className="text-muted-foreground">{t('storeAssistant.aiOff.body')}</p>
          </div>
        </div>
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
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">{t('storeAssistant.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('storeAssistant.intro')}</p>
      </div>

      {settings.isPending ? (
        <LoadingState rows={4} label={t('storeAssistant.settingsLoading')} />
      ) : settings.isError ? (
        <ErrorState error={settings.error} onRetry={() => settings.refetch()} title={t('storeAssistant.settingsLoadFailed')} />
      ) : (
        <AssistantSettingsCard key={settings.data.updated_at ?? 'new'} settings={settings.data} />
      )}

      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-lg font-semibold">{t('storeAssistant.asked.title')}</h2>
            <p role="note" className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <ClockIcon className="size-4 shrink-0" aria-hidden />
              {t('storeAssistant.asked.kept', { days: KEPT_DAYS })}
            </p>
          </div>
          <fieldset className="flex flex-wrap items-end gap-2">
            <legend className="sr-only">{t('storeAssistant.range.legend')}</legend>
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${id}-from`}>{t('storeAssistant.range.from')}</Label>
              <Input id={`${id}-from`} type="date" className="w-40" value={range.from} max={range.to || undefined} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${id}-to`}>{t('storeAssistant.range.to')}</Label>
              <Input id={`${id}-to`} type="date" className="w-40" value={range.to} min={range.from || undefined} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} />
            </div>
            {changed && <Button variant="ghost" onClick={() => setRange(initial)}>{t('storeAssistant.range.reset', { days: KEPT_DAYS })}</Button>}
          </fieldset>
        </div>
        <AssistantSummaryCards range={range} />
        <AssistantConversations range={range} timeZone={timeZone} />
      </div>
    </>
  )
}
