import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useLocation } from 'react-router'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { PageFields, PageItem } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { FEATURE_LABELS, useAiSettingsQuery, useAiUsageQuery, useUpdateAiSettingsMutation, type AiSettings, type AiUsage } from '@/features/ai/api'
import { formatMonth } from '@/features/supplier-performance/performance'
import { errorMessage } from '@/i18n/api-errors'
import { enumLabel } from '@/i18n/labels'
import { useI18n, useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { useReportDirty } from '@/lib/dirty-parts'

const numberFormat = new Intl.NumberFormat('en-US')
const MAX_BUDGET = 10_000_000_000

/** Organization → AI assistant (ai.manage): switch, monthly token budget and this month's usage. */
export function AiSettingsCard() {
  const settings = useAiSettingsQuery()
  const usage = useAiUsageQuery()
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const location = useLocation()
  const ready = !settings.isPending

  // Links from the AI pages land on this card.
  useEffect(() => {
    if (ready && location.hash === '#ai-settings') ref.current?.scrollIntoView?.({ block: 'start' })
  }, [ready, location.hash])

  return (
    <Card id="ai-settings" ref={ref} className="scroll-mt-20">
      <CardHead h2 title={t('ai.settings.title')} description={t('ai.settings.description')} />
      <CardContent className="flex flex-col gap-6">
        {settings.isPending ? (
          <LoadingState rows={3} label={t('ai.settings.loading')} />
        ) : settings.error ? (
          <ErrorState error={settings.error} onRetry={() => settings.refetch()} />
        ) : (
          <SettingsForm key={JSON.stringify(settings.data)} settings={settings.data} />
        )}
        <section aria-labelledby="ai-usage-heading" className="flex flex-col gap-3">
          <PageItem id="usage">{(words) => <h3 id="ai-usage-heading" className="text-sm font-semibold">{words(t('ai.usage.title'))}</h3>}</PageItem>
          {usage.isPending ? (
            <LoadingState rows={2} label={t('ai.usage.loading')} />
          ) : usage.error ? (
            <ErrorState error={usage.error} onRetry={() => usage.refetch()} />
          ) : (
            <UsageView usage={usage.data} />
          )}
        </section>
      </CardContent>
    </Card>
  )
}

function SettingsForm({ settings }: { settings: AiSettings }) {
  const id = useId()
  const t = useT()
  const update = useUpdateAiSettingsMutation()
  const [enabled, setEnabled] = useState(settings.enabled)
  const [budget, setBudget] = useState(settings.monthly_token_budget === null ? '' : String(settings.monthly_token_budget))
  const [error, setError] = useState<string | null>(null)

  const parsed = budget.trim() === '' ? null : /^\d+$/.test(budget.trim()) ? Number(budget.trim()) : NaN
  const dirty = enabled !== settings.enabled || parsed !== settings.monthly_token_budget
  useReportDirty('ai', dirty)
  const defaultBudget = settings.default_monthly_token_budget

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (parsed !== null && (!Number.isInteger(parsed) || parsed > MAX_BUDGET)) {
      setError(t('ai.settings.budgetInvalid', { max: numberFormat.format(MAX_BUDGET) }))
      return
    }
    setError(null)
    update.mutate(
      { enabled, monthly_token_budget: parsed },
      {
        onSuccess: () => toast.success(t('ai.settings.saved')),
        onError: (err) => setError(err instanceof ApiError ? (err.fieldErrors.monthly_token_budget?.[0] ?? err.fieldErrors.enabled?.[0] ?? errorMessage(err)) : t('ai.settings.saveFailed')),
      },
    )
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4" aria-label={t('ai.settings.form')}>
      {!settings.available && (
        <p role="note" className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
          {t('ai.settings.notAvailable')}
        </p>
      )}
      <PageItem id="enabled">
        {(words, help) => (
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${id}-enabled`}>{words(t('ai.settings.enable'))}</Label>
              <p className="text-sm text-muted-foreground" id={`${id}-enabled-hint`}>{help(t('ai.settings.enableHint'))}</p>
            </div>
            <Switch id={`${id}-enabled`} checked={enabled} onCheckedChange={setEnabled} aria-describedby={`${id}-enabled-hint`} />
          </div>
        )}
      </PageItem>
      <PageFields className="grid gap-4 sm:grid-cols-2">
        <PageItem id="budget">
          {(words, help) => (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-budget`}>{words(t('ai.settings.budget'))}</Label>
              <Input
                id={`${id}-budget`}
                inputMode="numeric"
                placeholder={defaultBudget !== null ? t('ai.settings.budgetDefault', { budget: numberFormat.format(defaultBudget) }) : t('ai.settings.budgetAppDefault')}
                value={budget}
                aria-invalid={error ? true : undefined}
                aria-describedby={`${id}-budget-hint`}
                onChange={(e) => {
                  setBudget(e.target.value)
                  if (error) setError(null)
                }}
              />
              <p id={`${id}-budget-hint`} className={error ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
                {error ?? help(t('ai.settings.budgetHint'))}
              </p>
            </div>
          )}
        </PageItem>
        <PageItem id="sharing">
          {(words) => (
            <div className="flex flex-col gap-1.5">
              <span className="text-sm leading-none font-medium">{words(t('ai.settings.sharing'))}</span>
              <p className="text-sm text-muted-foreground">{settings.data_sharing_level === 'aggregates' ? t('ai.settings.sharing.aggregates') : settings.data_sharing_level}</p>
            </div>
          )}
        </PageItem>
      </PageFields>
      <div className="flex justify-end gap-2">
        <PageItem id="discard">
          {(words) => (
            <Button type="button" variant="outline" disabled={!dirty || update.isPending} onClick={() => { setEnabled(settings.enabled); setBudget(settings.monthly_token_budget === null ? '' : String(settings.monthly_token_budget)); setError(null) }}>
              {words(t('ai.settings.discard'))}
            </Button>
          )}
        </PageItem>
        <PageItem id="save">
          {(words) => (
            <Button type="submit" disabled={!dirty || update.isPending}>
              {update.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {words(t('ai.settings.save'))}
            </Button>
          )}
        </PageItem>
      </div>
    </form>
  )
}

function UsageView({ usage }: { usage: AiUsage }) {
  const { t, locale } = useI18n()
  const limited = usage.budget !== null && usage.budget > 0
  const percent = limited ? Math.min(100, Math.round((usage.total_tokens / (usage.budget as number)) * 100)) : null
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-1 gap-3 text-sm min-[400px]:grid-cols-3">
        <div className="rounded-md border p-3">
          <dt className="text-xs text-muted-foreground">{usage.month ? t('ai.usage.tokensIn', { month: formatMonth(usage.month, locale === 'bn') }) : t('ai.usage.tokens')}</dt>
          <dd className="font-mono text-lg font-semibold" data-testid="ai-usage-tokens">{numberFormat.format(usage.total_tokens)}</dd>
        </div>
        <div className="rounded-md border p-3">
          <dt className="text-xs text-muted-foreground">{t('ai.usage.budget')}</dt>
          <dd className="font-mono text-lg font-semibold">{limited ? numberFormat.format(usage.budget as number) : t('ai.usage.noLimit')}</dd>
        </div>
        <div className="rounded-md border p-3">
          <dt className="text-xs text-muted-foreground">{t('ai.usage.requests')}</dt>
          <dd className="font-mono text-lg font-semibold">{numberFormat.format(usage.requests)}</dd>
        </div>
      </dl>
      {percent !== null && (
        <div className="flex flex-col gap-1">
          <div role="progressbar" aria-label={t('ai.usage.progress')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-2 overflow-hidden rounded-full bg-muted">
            <div className={percent >= 90 ? 'h-full bg-destructive' : percent >= 75 ? 'h-full bg-warning' : 'h-full bg-primary'} style={{ width: `${percent}%` }} />
          </div>
          <p className="text-xs text-muted-foreground">{t('ai.usage.percent', { percent: String(percent), input: numberFormat.format(usage.input_tokens), output: numberFormat.format(usage.output_tokens) })}</p>
        </div>
      )}
      {usage.by_feature.length > 0 ? (
        <div className="overflow-x-auto rounded-md border">
          <Table aria-label={t('ai.usage.byFeature')}>
            <TableHeader>
              <TableRow>
                <TableHead column="feature" scope="col">{t('ai.usage.feature')}</TableHead>
                <TableHead column="requests" scope="col" className="text-right">{t('ai.usage.requests')}</TableHead>
                <TableHead column="tokens" scope="col" className="text-right">{t('ai.usage.tokensCol')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {usage.by_feature.map((f) => (
                <TableRow key={f.feature}>
                  <TableCell column="feature">{enumLabel(t, 'ai.feature', f.feature, FEATURE_LABELS[f.feature] ?? f.feature.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()))}</TableCell>
                  <TableCell column="requests" className="text-right font-mono">{numberFormat.format(f.requests)}</TableCell>
                  <TableCell column="tokens" className="text-right font-mono">{numberFormat.format(f.tokens)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('ai.usage.none')}</p>
      )}
    </div>
  )
}
