import { ErrorState, LoadingState } from '@/components/common/state-views'
import { PageFields, PageItem } from '@/components/common/page-part'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useT } from '@/i18n/use-i18n'
import { useAssistantSummaryQuery, type SummaryRange } from './api'
import { toolLabel } from './model'

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{label}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        <p className="text-2xl font-semibold tabular-nums">{value}</p>
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
      </CardContent>
    </Card>
  )
}

/** AI2b summary cards for the chosen days: chats, messages, hand-offs, standard replies, most used tools. */
export function AssistantSummaryCards({ range }: { range: SummaryRange }) {
  const t = useT()
  const summary = useAssistantSummaryQuery(range)

  if (summary.isPending) return <LoadingState rows={2} label={t('storeAssistant.summary.loading')} />
  if (summary.isError) return <ErrorState error={summary.error} onRetry={() => summary.refetch()} title={t('storeAssistant.summary.loadFailed')} />

  const s = summary.data
  const fallbacks = s.unavailable + s.limit + s.budget
  const fallbackParts = [
    s.unavailable > 0 && t('storeAssistant.summary.unavailable', { count: s.unavailable }),
    s.limit > 0 && t('storeAssistant.summary.limit', { count: s.limit }),
    s.budget > 0 && t('storeAssistant.summary.budget', { count: s.budget }),
  ].filter(Boolean)

  return (
    <PageFields as="section" aria-label={t('storeAssistant.summary.label')} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="assistant-summary">
      <PageItem id="chats">
        {(words) => <Stat label={words(t('storeAssistant.summary.chats'))} value={s.conversations.toLocaleString('en-US')} note={t('storeAssistant.summary.messages', { count: s.messages })} />}
      </PageItem>
      <PageItem id="handed_off">
        {(words) => <Stat label={words(t('storeAssistant.summary.handedOff'))} value={`${s.handed_off_percent}%`} note={t('storeAssistant.summary.handedOffNote', { count: s.handed_off })} />}
      </PageItem>
      <PageItem id="standard_replies">
        {(words) => <Stat label={words(t('storeAssistant.summary.standardReplies'))} value={fallbacks.toLocaleString('en-US')} note={fallbackParts.length > 0 ? fallbackParts.join(' · ') : t('storeAssistant.summary.allAnswered')} />}
      </PageItem>
      <PageItem id="top_tools">
      {(words) => (
      <Card size="sm">
        <CardHeader>
          <CardTitle>{words(t('storeAssistant.summary.topTools'))}</CardTitle>
        </CardHeader>
        <CardContent>
          {s.top_tools.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('storeAssistant.summary.noTools')}</p>
          ) : (
            <ol className="flex flex-col gap-0.5 text-sm">
              {s.top_tools.slice(0, 3).map((t) => (
                <li key={t.name} className="flex justify-between gap-2">
                  <span className="truncate">{toolLabel(t.name)}</span>
                  <span className="text-muted-foreground tabular-nums">{t.count.toLocaleString('en-US')}</span>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>
      )}
      </PageItem>
    </PageFields>
  )
}
