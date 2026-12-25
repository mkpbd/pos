import { useEffect, useRef } from 'react'
import { CircleAlertIcon, CircleCheckIcon, LightbulbIcon, Loader2Icon, RefreshCwIcon, TriangleAlertIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import { useDesignT } from './app-design-context'
import { PanelHeader, SectionTitle } from './panel-header'
import { countsText, groupBySeverity, type PageCheckFix, type PageCheckIssue, type PageCheckSeverity } from './page-check'
import { speedScore } from './page-check-speed'
import { SpeedScore } from './speed-score'
import type { PageCheck, ServerCheckState } from './use-page-check'

/*
 * B10 Check page panel (contract §2): the issues by severity with a Fix it action, the server
 * checks' state, and the summary the publish dialog shows too. Errors never block publishing.
 * B15: a "Speed" group under them — the speed score and its issues (most points first).
 */

const SEVERITY_ICON: Record<PageCheckSeverity, typeof CircleAlertIcon> = { error: CircleAlertIcon, warning: TriangleAlertIcon, tip: LightbulbIcon }
const SEVERITY_TONE: Record<PageCheckSeverity, string> = {
  error: 'text-destructive',
  warning: 'text-warning-soft-foreground',
  tip: 'text-muted-foreground',
}

export function ServerCheckNote({ server, onRetry }: { server: ServerCheckState; onRetry: () => void }) {
  const t = useT()
  if (server.status === 'running') {
    return (
      <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2Icon className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden /> {t('builderChecks.panel.serverRunning')}
      </p>
    )
  }
  if (server.status === 'failed') {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-warning-soft-foreground">
        <TriangleAlertIcon className="size-3.5" aria-hidden /> {t('builderChecks.panel.serverFailed')}
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          <RefreshCwIcon aria-hidden /> {t('builderChecks.panel.tryAgain')}
        </Button>
      </div>
    )
  }
  return null
}

export function IssueRow({ issue, label, onShow, onFix }: { issue: PageCheckIssue; label: string | null; onShow: (issue: PageCheckIssue) => void; onFix: (issue: PageCheckIssue, fix?: PageCheckFix) => void }) {
  const Icon = SEVERITY_ICON[issue.severity]
  const t = useT()
  return (
    <li className="flex gap-2 py-2.5" data-testid={`check-issue-${issue.code}`}>
      <Icon className={cn('mt-0.5 size-4 shrink-0', SEVERITY_TONE[issue.severity])} aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-sm">{issue.message}</p>
        {label && (
          <button type="button" className="w-fit max-w-full truncate text-left text-xs text-muted-foreground underline-offset-2 hover:underline focus-visible:underline" onClick={() => onShow(issue)}>
            {label}
          </button>
        )}
        {/* B24b: `more` fixes after the first one ("Edit · Hide"). */}
        {issue.fix && (
          <div className="flex flex-wrap gap-1.5">
            {[issue.fix, ...(issue.more ?? [])].map((fix, i) => (
              <Button key={i} type="button" variant="outline" size="sm" className="w-fit" onClick={() => (i === 0 ? onFix(issue) : onFix(issue, fix))} aria-label={t('builderChecks.panel.fixAria', { fix: fix.label, message: issue.message })}>
                {fix.label}
              </Button>
            ))}
          </div>
        )}
      </div>
    </li>
  )
}

const penalty = (issue: PageCheckIssue) => (typeof issue.details?.penalty === 'number' ? issue.details.penalty : 0)

/** The Check page panel (in place of the left panel while it is open). */
export function CheckPanel({ check, speed: withSpeed = true, labelOf, onShow, onFix, onClose }: {
  check: PageCheck
  /** U1: false for an admin page: its speed is not the design's. */
  speed?: boolean
  /** A node's name ("Heading: Fresh today"); null when it isn't on the page. */
  labelOf: (nodeId: string) => string | null
  onShow: (issue: PageCheckIssue) => void
  /** B24b: `fix` is the button pressed (default: the issue's first fix). */
  onFix: (issue: PageCheckIssue, fix?: PageCheckFix) => void
  onClose: () => void
}) {
  const groups = groupBySeverity(check.issues.filter((issue) => issue.group !== 'speed'))
  const speed = speedScore(check.issues)
  const speedIssues = [...speed.issues].sort((a, b) => penalty(b) - penalty(a))
  const headingRef = useRef<HTMLHeadingElement>(null)
  const t = useT()
  const say = useDesignT()
  useEffect(() => headingRef.current?.focus(), [])
  return (
    <section aria-labelledby="page-check-title" className="flex min-h-0 flex-1 flex-col" data-testid="check-panel">
      <PanelHeader
        id="page-check-title"
        headingRef={headingRef}
        title={t('builderChecks.panel.title')}
        closeLabel={t('builderChecks.panel.closeAria')}
        onClose={onClose}
        actions={
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t('builderChecks.panel.checkAgain')} title={t('builderChecks.panel.checkAgain')} disabled={check.server.status === 'running'} onClick={() => void check.runServer()}>
            <RefreshCwIcon />
          </Button>
        }
      />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-3">
        <p role="status" aria-live="polite" className="text-sm font-medium" data-testid="check-summary">
          {countsText(check.counts)}
        </p>
        <ServerCheckNote server={check.server} onRetry={() => void check.runServer()} />
        {groups.length === 0 ? (
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <CircleCheckIcon className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> {say('builderChecks.panel.nothing')}
          </p>
        ) : (
          groups.map((group) => (
            <div key={group.severity} className="flex flex-col">
              <h3 className={cn('text-xs font-semibold tracking-wide uppercase', SEVERITY_TONE[group.severity])}>
                {t('builderChecks.panel.groupHeading', { label: group.label, count: String(group.issues.length) })}
              </h3>
              <ul className="divide-y" aria-label={group.label}>
                {group.issues.map((issue) => (
                  <IssueRow key={issue.key} issue={issue} label={issue.node_id ? labelOf(issue.node_id) : t('builderChecks.panel.pageSettings')} onShow={onShow} onFix={onFix} />
                ))}
              </ul>
            </div>
          ))
        )}
        {withSpeed && (
          <div className="flex flex-col gap-2 border-t pt-3" data-testid="check-speed">
            <SectionTitle>{t('builderChecks.panel.speed')}</SectionTitle>
            <SpeedScore score={speed.score} rating={speed.rating} label={speed.label} />
            {speedIssues.length > 0 && (
              <ul className="divide-y" aria-label={t('builderChecks.panel.speed')}>
                {speedIssues.map((issue) => (
                  <IssueRow key={issue.key} issue={issue} label={issue.node_id ? labelOf(issue.node_id) : null} onShow={onShow} onFix={onFix} />
                ))}
              </ul>
            )}
          </div>
        )}
        <p className="mt-auto pt-2 text-xs text-muted-foreground">{say('builderChecks.panel.footer')}</p>
      </div>
    </section>
  )
}
