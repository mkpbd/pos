import { useEffect, useId, useRef, useState } from 'react'
import { CircleAlertIcon, FlaskConicalIcon, PlayIcon, ShieldCheckIcon, SquareIcon, Trash2Icon, TrophyIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { CHART_THEME_CLASS } from '@/components/common/charts/chart-utils'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { currentI18n, useI18n, useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import type { BuilderContent } from '@/storefront/builder/types'
import { nodeName, useCommands, useEditorUi } from '../commands'
import { formatCount, formatPercent } from '../insights/insights-model'
import { useEditor, useEditorStoreApi } from '../store'
import { ExperimentChart } from './experiment-chart'
import { testNameFor } from './test-name'
import { useExperimentResultsQuery, type ExperimentResults, type ResultsDevice } from './experiments-api'
import { useExperimentsUi } from './experiments-context'
import {
  armSections,
  canHaveExperiments,
  createTest,
  experimentProblems,
  experimentsOf,
  goalWords,
  GOALS,
  NAME_MAX,
  removeTest,
  shownArms,
  SPLIT_MAX,
  SPLIT_MIN,
  SPLIT_STEP,
  startReason,
  STATUS_WORDS,
  testReason,
  updateExperiment,
  type Experiment,
  type ExperimentArm,
  type ExperimentGoal,
} from './experiments-model'
import { CONFIDENCE_WORDS, cumulativeRates, dataProgress, progressText, rateText, recommendationText, resultHeadline } from './results-words'

/*
 * B13 A/B tests panel (in place of the left panel while open, like Insights): each test of the
 * page with its name, goal, split, the two versions (show either on the canvas), start / stop,
 * live results in plain words with the progress towards enough data and a small chart, and
 * Keep A / Keep B. Start, stop and keep need the publish permission; they change the draft and
 * take effect when the page is published.
 */

const DEVICES: ResultsDevice[] = ['all', 'desktop', 'tablet', 'mobile']

const STATUS_STYLE: Record<Experiment['status'], string> = {
  draft: 'border-border bg-muted text-foreground',
  running: 'border-emerald-700/30 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100',
  stopped: 'border-amber-700/30 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100',
  ended: 'border-border bg-muted text-foreground',
}

function dayText(iso: string | null, timeZone: string | undefined): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  // English as before; Bangla in bn-BD with Latin digits.
  const bangla = currentI18n().locale === 'bn'
  const tag = bangla ? 'bn-BD' : 'en-GB'
  const format: Intl.DateTimeFormatOptions = bangla ? { day: 'numeric', month: 'short', year: 'numeric', numberingSystem: 'latn' } : { day: 'numeric', month: 'short', year: 'numeric' }
  try {
    return date.toLocaleDateString(tag, { ...format, timeZone })
  } catch {
    return date.toLocaleDateString(tag, format)
  }
}

type Props = {
  canPublish: boolean
  /** storefront.view: results can be read. */
  canView: boolean
  timeZone: string | undefined
  onClose: () => void
}

export function ExperimentsPanel({ canPublish, canView, timeZone, onClose }: Props) {
  const ui = useExperimentsUi()
  const store = useEditorStoreApi()
  const content = useEditor((s) => s.content)
  const selection = useEditor((s) => s.selection)
  const documentKind = useEditor((s) => s.document.kind)
  // B16: while someone else edits, the tests can be read, not started, stopped or kept.
  const readOnly = useEditor((s) => s.readOnly)
  const { single = false } = useEditorUi()
  const commands = useCommands()
  const t = useT()
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (!ui?.focusId) headingRef.current?.focus()
  }, [ui?.focusId])
  if (!ui) return null
  const list = experimentsOf(content)
  const selectedSection = selection && content.sections.some((s) => s.id === selection) ? selection : null
  const selectedReason = selectedSection ? testReason(content, selectedSection, { kind: documentKind, single }) : null

  const testSelected = () => {
    if (!selectedSection) return
    const state = store.getState()
    const result = createTest(state.content, selectedSection, testNameFor(state.content, selectedSection))
    if (!result || !state.apply(() => result.content, { select: result.copyId })) return
    ui.pick(result.experimentId, 'B')
    ui.openTest(result.experimentId)
    commands.reveal(result.copyId)
    toast.success(t('builderPanels.ab.versionB'))
  }

  return (
    <section aria-labelledby="ab-title" className="flex min-h-0 flex-1 flex-col" data-testid="ab-panel">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <h2 id="ab-title" ref={headingRef} tabIndex={-1} className="flex-1 text-sm font-semibold outline-none">
          {t('builderPanels.ab.title')}
        </h2>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t('builderPanels.ab.close')} title={t('common.close')} onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 py-3">
        <fieldset disabled={readOnly} className="m-0 flex min-w-0 flex-1 flex-col gap-4 border-0 p-0">
        <p className="text-sm text-muted-foreground">{t('builderPanels.ab.intro')}</p>
        {!canHaveExperiments(documentKind) || single ? (
          <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">{t('builderPanels.ab.notHere')}</p>
        ) : list.length === 0 ? (
          <div className="flex flex-col gap-2 rounded-md border border-dashed p-3 text-sm" data-testid="ab-empty">
            <p className="font-medium">{t('builderPanels.ab.empty')}</p>
            <p className="text-muted-foreground">{t('builderPanels.ab.emptyHint')}</p>
            {selectedSection && (
              <Button type="button" size="sm" className="self-start" disabled={selectedReason !== null} onClick={testSelected}>
                <FlaskConicalIcon data-icon="inline-start" /> {t('builderPanels.ab.testSelected')}
              </Button>
            )}
            {selectedReason && <p className="text-xs text-muted-foreground">{selectedReason}</p>}
          </div>
        ) : (
          list.map((experiment) => <TestCard key={experiment.id} experiment={experiment} content={content} canPublish={canPublish} canView={canView} timeZone={timeZone} />)
        )}
        <p className="mt-auto flex items-start gap-1.5 pt-2 text-xs text-muted-foreground">
          <ShieldCheckIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {t('builderPanels.ab.privacy')}
        </p>
        </fieldset>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------------------- one test ---- */

function TestCard({ experiment, content, canPublish, canView, timeZone }: { experiment: Experiment; content: BuilderContent; canPublish: boolean; canView: boolean; timeZone: string | undefined }) {
  const ui = useExperimentsUi()!
  const store = useEditorStoreApi()
  const selection = useEditor((s) => s.selection)
  const published = useEditor((s) => s.document.published)
  const { registry, globals } = useEditorUi()
  const commands = useCommands()
  const t = useT()
  const ref = useRef<HTMLElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const ids = useId()
  const [removeOpen, setRemoveOpen] = useState(false)
  const id = experiment.id
  const focused = ui.focusId === id
  useEffect(() => {
    if (!focused) return
    ref.current?.scrollIntoView?.({ block: 'nearest' })
    headingRef.current?.focus()
  }, [focused])

  const arms = armSections(content, id)
  const shown = shownArms(content, ui.picked, selection)[id] ?? 'A'
  const problems = experimentProblems(content, id)
  const running = experiment.status === 'running'
  const ended = experiment.status === 'ended'
  const locked = running || ended
  const busy = ui.pending?.startsWith(`${id}:`) ?? false
  const live = running && experiment.started_at !== null && published?.published_at != null && Date.parse(published.published_at) >= Date.parse(experiment.started_at)
  const edit = (patch: Parameters<typeof updateExperiment>[2], key: string) => store.getState().apply((c) => updateExperiment(c, id, patch), { coalesceKey: `ab:${id}:${key}` })
  const nameOf = (sectionId: string) => {
    const section = content.sections.find((s) => s.id === sectionId)
    return section ? nodeName(section, registry, globals) : t('builderPanels.ab.section')
  }
  const show = (arm: ExperimentArm) => {
    ui.pick(id, arm)
    const first = arms[arm][0]
    if (first) {
      store.getState().select(first)
      commands.reveal(first)
    }
  }
  const start = startReason(content, experiment)
  const permission = canPublish ? null : t('builderPanels.ab.noPermission')

  const statusNote = (() => {
    const split = `${experiment.split}\u00a0%`
    const arm = experiment.winner ?? 'A'
    switch (experiment.status) {
      case 'draft':
        return t('builderPanels.ab.note.draft')
      case 'running':
        return live
          ? t('builderPanels.ab.note.runningSince', { day: dayText(experiment.started_at, timeZone) ?? t('builderPanels.ab.note.sincePublished'), split })
          : t('builderPanels.ab.note.startsOnPublish', { split })
      case 'stopped': {
        const day = dayText(experiment.ended_at, timeZone)
        return day ? t('builderPanels.ab.note.stoppedOn', { day, arm }) : t('builderPanels.ab.note.stopped', { arm })
      }
      case 'ended': {
        const day = dayText(experiment.ended_at, timeZone)
        return day ? t('builderPanels.ab.note.endedOn', { day, arm }) : t('builderPanels.ab.note.ended', { arm })
      }
    }
  })()

  return (
    <article ref={ref} aria-labelledby={`${ids}-title`} className={cn('flex flex-col gap-3 rounded-md border p-3', focused && 'ring-2 ring-ring')} data-testid={`ab-test-${id}`}>
      <div className="flex items-start gap-2">
        <FlaskConicalIcon className="mt-0.5 size-4 shrink-0 text-violet-700 dark:text-violet-300" aria-hidden />
        <h3 id={`${ids}-title`} ref={headingRef} tabIndex={-1} className="min-w-0 flex-1 text-sm font-semibold break-words outline-none">
          {experiment.name}
        </h3>
        <Badge variant="outline" className={cn('shrink-0', STATUS_STYLE[experiment.status])} data-testid="ab-status">
          {STATUS_WORDS[experiment.status]}
        </Badge>
      </div>
      <p className="text-xs text-muted-foreground" data-testid="ab-status-note">{statusNote}</p>

      <div className="flex flex-col gap-1">
        <Label htmlFor={`${ids}-name`} className="text-xs">{t('builderPanels.ab.name')}</Label>
        <Input id={`${ids}-name`} className="h-8" value={experiment.name} maxLength={NAME_MAX} onChange={(e) => edit({ name: e.target.value }, 'name')} onBlur={(e) => !e.target.value.trim() && edit({ name: t('builderPanels.ab.defaultName') }, 'name')} />
      </div>

      {!ended && (
        <div className="flex flex-col gap-1.5" role="group" aria-label={t('builderPanels.ab.versions')}>
          <span className="text-xs font-medium">{t('builderPanels.ab.versions')}</span>
          {(['A', 'B'] as const).map((arm) => (
            <div key={arm} className="flex items-center gap-2 text-xs">
              <span aria-hidden className={cn('h-4 w-0.5 shrink-0 rounded', arm === 'A' ? 'bg-violet-600 dark:bg-violet-400' : 'bg-teal-700 dark:bg-teal-400')} />
              <span className="min-w-0 flex-1 truncate">
                <span className="font-semibold">{t('builderPanels.ab.version', { arm })}</span>
                {arm === 'A' ? t('builderPanels.ab.original') : ''}: {arms[arm].length === 0 ? <span className="text-destructive">{t('builderPanels.ab.noSections')}</span> : arms[arm].length > 1 ? t('builderPanels.ab.more', { name: nameOf(arms[arm][0]!), count: String(arms[arm].length - 1) }) : nameOf(arms[arm][0]!)}
              </span>
              <Button type="button" variant={shown === arm ? 'secondary' : 'outline'} size="xs" aria-pressed={shown === arm} disabled={arms[arm].length === 0} onClick={() => show(arm)} aria-label={t('builderPanels.ab.showOnCanvas', { arm })}>
                {t(shown === arm ? 'builderPanels.ab.showing' : 'builderPanels.ab.show')}
              </Button>
            </div>
          ))}
        </div>
      )}

      {!ended && (
        <div className="grid grid-cols-1 gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${ids}-goal`} className="text-xs">{t('builderPanels.ab.goal')}</Label>
            <Select value={experiment.goal} disabled={locked} onValueChange={(value) => edit({ goal: value as ExperimentGoal }, 'goal')}>
              <SelectTrigger id={`${ids}-goal`} size="sm" className="w-full" data-testid="ab-goal"><SelectValue /></SelectTrigger>
              <SelectContent>
                {GOALS.map((g) => <SelectItem key={g.value} value={g.value}>{g.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <Label htmlFor={`${ids}-split`} className="text-xs">{t('builderPanels.ab.split')}</Label>
              <output htmlFor={`${ids}-split`} className="text-xs font-semibold tabular-nums" data-testid="ab-split-value">{experiment.split}{'\u00a0'}%</output>
            </div>
            <input
              id={`${ids}-split`}
              type="range"
              min={SPLIT_MIN}
              max={SPLIT_MAX}
              step={SPLIT_STEP}
              value={experiment.split}
              disabled={locked}
              aria-valuetext={t('builderPanels.ab.splitValue', { b: `${experiment.split}\u00a0%`, a: `${100 - experiment.split}\u00a0%` })}
              onChange={(e) => edit({ split: Number(e.target.value) }, 'split')}
              className="h-6 w-full accent-[var(--primary)] disabled:opacity-50"
              data-testid="ab-split"
            />
            <span className="text-xs text-muted-foreground">{t('builderPanels.ab.splitA', { a: `${100 - experiment.split}\u00a0%` })}</span>
          </div>
          {running && <p className="text-xs text-muted-foreground">{t('builderPanels.ab.lockedWhileRunning')}</p>}
        </div>
      )}

      {problems.length > 0 && !ended && (
        <ul className="flex flex-col gap-1 rounded-md border border-destructive/40 bg-destructive/5 p-2 text-xs" aria-label={t('builderPanels.ab.problems')} data-testid="ab-problems">
          {problems.map((p) => (
            <li key={p} className="flex items-start gap-1.5">
              <CircleAlertIcon className="mt-0.5 size-3.5 shrink-0 text-destructive" aria-hidden /> {p}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        {(experiment.status === 'draft' || experiment.status === 'stopped') && (
          <Button type="button" size="sm" disabled={busy} aria-disabled={permission ?? start ? true : undefined} title={permission ?? start ?? undefined} onClick={() => (permission ?? start ? toast.info((permission ?? start)!) : void ui.run(id, { kind: 'start' }))} data-testid="ab-start">
            <PlayIcon data-icon="inline-start" /> {t(experiment.status === 'stopped' ? 'builderPanels.ab.startAgain' : 'builderPanels.ab.start')}
          </Button>
        )}
        {running && (
          <Button type="button" size="sm" variant="outline" disabled={busy} aria-disabled={permission ? true : undefined} title={permission ?? undefined} onClick={() => (permission ? toast.info(permission) : void ui.run(id, { kind: 'stop' }))} data-testid="ab-stop">
            <SquareIcon data-icon="inline-start" /> {t('builderPanels.ab.stop')}
          </Button>
        )}
        {(experiment.status === 'draft' || ended) && (
          <Button type="button" size="sm" variant="ghost" onClick={() => setRemoveOpen(true)} data-testid="ab-remove">
            <Trash2Icon data-icon="inline-start" /> {t(ended ? 'builderPanels.ab.removeFromList' : 'builderPanels.ab.remove')}
          </Button>
        )}
      </div>
      {(permission ?? start) && (experiment.status === 'draft' || experiment.status === 'stopped') && <p className="text-xs text-muted-foreground">{permission ?? start}</p>}

      {experiment.status !== 'draft' &&
        (canView ? (
          <Results experiment={experiment} canPublish={canPublish} busy={busy} />
        ) : (
          <p className="text-xs text-muted-foreground">{t('builderPanels.ab.noResults')}</p>
        ))}

      <ConfirmDialog
        open={removeOpen}
        onOpenChange={setRemoveOpen}
        title={t(ended ? 'builderPanels.ab.removeListTitle' : 'builderPanels.ab.removeTitle')}
        description={t(ended ? 'builderPanels.ab.removeListBody' : 'builderPanels.ab.removeBody')}
        confirmLabel={t(ended ? 'builderPanels.ab.removeFromList' : 'builderPanels.ab.remove')}
        onConfirm={() => {
          setRemoveOpen(false)
          store.getState().apply((c) => removeTest(c, id, ended ? (experiment.winner ?? 'A') : 'A'))
          toast.success(t(ended ? 'builderPanels.ab.removedFromList' : 'builderPanels.ab.removed'))
        }}
      />
      <span className="sr-only" aria-live="polite">{busy ? t('builderPanels.ab.working') : ''}</span>
    </article>
  )
}

/* ------------------------------------------------------------------------------- results ----- */

function Results({ experiment, canPublish, busy }: { experiment: Experiment; canPublish: boolean; busy: boolean }) {
  const ui = useExperimentsUi()!
  const documentId = useEditor((s) => s.document.id)
  const [device, setDevice] = useState<ResultsDevice>('all')
  const [keep, setKeep] = useState<ExperimentArm | null>(null)
  const t = useT()
  const ids = useId()
  const query = useExperimentResultsQuery(documentId, experiment.id, device, experiment.goal, true)
  const data = query.data
  const ended = experiment.status === 'ended'

  return (
    <div className="flex flex-col gap-3 border-t pt-3" data-testid="ab-results">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">{t('builderPanels.ab.results')}</h4>
        <Label htmlFor={`${ids}-device`} className="sr-only">{t('builderPanels.ab.device')}</Label>
        <Select value={device} onValueChange={(v) => setDevice(v as ResultsDevice)}>
          <SelectTrigger id={`${ids}-device`} size="sm" className="w-36" data-testid="ab-device"><SelectValue /></SelectTrigger>
          <SelectContent>
            {DEVICES.map((d) => <SelectItem key={d} value={d}>{t(`builderPanels.ab.device.${d}`)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {query.isPending && !data ? (
        <LoadingState rows={3} label={t('builderPanels.ab.loadingResults')} />
      ) : query.error && !data ? (
        <ErrorState title={t('builderPanels.ab.resultsError')} error={query.error} onRetry={() => void query.refetch()} />
      ) : data ? (
        <div className={cn('flex flex-col gap-3 transition-opacity motion-reduce:transition-none', query.isFetching && 'opacity-60')} aria-busy={query.isFetching || undefined}>
          <ResultFigures results={data} goal={experiment.goal} />
          {!ended && experiment.status !== 'draft' && (
            <div className="flex flex-col gap-2">
              <p className="text-sm" data-testid="ab-recommendation">{recommendationText(data)}</p>
              <div className="grid grid-cols-2 gap-2">
                {(['A', 'B'] as const).map((arm) => {
                  const suggested = data.enough_data && data.recommendation === (arm === 'A' ? 'keep_a' : 'keep_b')
                  const reason = canPublish ? null : t('builderPanels.ab.noPermissionKeep')
                  return (
                    <Button
                      key={arm}
                      type="button"
                      size="sm"
                      variant={suggested ? 'default' : 'outline'}
                      disabled={busy}
                      aria-disabled={reason ? true : undefined}
                      title={reason ?? undefined}
                      onClick={() => (reason ? toast.info(reason) : setKeep(arm))}
                      data-testid={`ab-keep-${arm}`}
                    >
                      {suggested && <TrophyIcon data-icon="inline-start" />} {t('builderPanels.ab.keep', { arm })}
                      {suggested && <span className="sr-only">{t('builderPanels.ab.suggested')}</span>}
                    </Button>
                  )
                })}
              </div>
            </div>
          )}
          <ConfirmDialog
            open={keep !== null}
            onOpenChange={(open) => !open && setKeep(null)}
            title={t('builderPanels.ab.keepTitle', { arm: keep ?? '' })}
            description={
              <>
                {t('builderPanels.ab.keepBody', { other: keep === 'A' ? 'B' : 'A', arm: keep ?? '' })}
                {!data.enough_data && <strong className="mt-2 block font-medium">{t('builderPanels.ab.keepGuess')}</strong>}
              </>
            }
            confirmLabel={t('builderPanels.ab.keepConfirm', { arm: keep ?? '' })}
            destructive={false}
            onConfirm={() => {
              const arm = keep
              setKeep(null)
              if (arm) void ui.run(experiment.id, { kind: 'keep', arm })
            }}
          />
        </div>
      ) : null}
    </div>
  )
}

function ResultFigures({ results, goal }: { results: ExperimentResults; goal: ExperimentGoal }) {
  const { t, money } = useI18n()
  const words = goalWords(goal)
  const progress = dataProgress(results)
  const percent = Math.round(progress * 100)
  const empty = results.arms.A.visitors === 0 && results.arms.B.visitors === 0
  return (
    <div className="flex flex-col gap-3">
      <p className="text-base leading-snug font-semibold" data-testid="ab-headline" aria-live="polite">{resultHeadline(results, goal)}</p>
      {results.enough_data && (
        <p className="text-xs text-muted-foreground" data-testid="ab-confidence">
          {t('builderPanels.ab.howSure')} <span className="font-medium text-foreground">{CONFIDENCE_WORDS[results.confidence]}</span>
        </p>
      )}
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between text-xs">
          <span id={`ab-progress-${goal}`} className="font-medium">{t('builderPanels.ab.enough')}</span>
          <span className="tabular-nums">{results.enough_data ? t('builderPanels.ab.enoughYes') : `${percent}\u00a0%`}</span>
        </div>
        <div
          role="progressbar"
          aria-labelledby={`ab-progress-${goal}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-valuetext={results.enough_data ? t('builderPanels.ab.enoughDone') : t('builderPanels.ab.enoughPart', { percent: `${percent}\u00a0%` })}
          className="h-2 overflow-hidden rounded-full bg-muted"
          data-testid="ab-progress"
        >
          <span className="block h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none" style={{ width: `${percent}%` }} />
        </div>
        <p className="text-xs text-muted-foreground">{progressText(results, goal)}</p>
      </div>
      {!empty && (
        <table className={cn('w-full text-xs', CHART_THEME_CLASS)} aria-label={t('builderPanels.ab.table')}>
          <thead>
            <tr className="text-left text-muted-foreground">
              <th scope="col" className="py-1 pr-2 font-medium">{t('builderPanels.ab.col.version')}</th>
              <th scope="col" className="px-1 py-1 text-right font-medium">{t('builderPanels.ab.col.visitors')}</th>
              <th scope="col" className="px-1 py-1 text-right font-medium capitalize">{words.noun}</th>
              <th scope="col" className="px-1 py-1 text-right font-medium">{t('builderPanels.ab.col.rate')}</th>
              <th scope="col" className="py-1 pl-1 text-right font-medium">{t('builderPanels.ab.col.sales')}</th>
            </tr>
          </thead>
          <tbody>
            {(['A', 'B'] as const).map((arm) => {
              const a = results.arms[arm]
              return (
                <tr key={arm} className="border-t" data-testid={`ab-row-${arm}`}>
                  <th scope="row" className="py-1 pr-2 text-left font-semibold">
                    <span className="flex items-center gap-1.5">
                      <svg width="10" height="4" aria-hidden className="shrink-0"><line x1="0" x2="10" y1="2" y2="2" stroke={arm === 'A' ? 'var(--viz-1)' : 'var(--viz-2)'} strokeWidth="2" strokeLinecap="round" /></svg>
                      {arm}
                    </span>
                  </th>
                  <td className="px-1 py-1 text-right tabular-nums">{formatCount(a.visitors)}</td>
                  <td className="px-1 py-1 text-right tabular-nums">{formatCount(a.goal_count)}</td>
                  <td className="px-1 py-1 text-right tabular-nums" title={rateText(a.rate, goal)}>{a.rate === null ? '—' : formatPercent(a.rate)}</td>
                  <td className="py-1 pl-1 text-right tabular-nums">{money(a.revenue, results.currency ?? undefined)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {!empty && results.daily.length > 0 && (
        <div className="flex flex-col gap-1">
          <h5 className="text-xs font-semibold">{t('builderPanels.ab.shareTitle', { did: words.did })}</h5>
          <ExperimentChart title={t('builderPanels.ab.shareChart', { did: words.did })} points={cumulativeRates(results.daily)} />
          <p className="text-xs text-muted-foreground">{t('builderPanels.ab.shareHint')}</p>
        </div>
      )}
    </div>
  )
}
