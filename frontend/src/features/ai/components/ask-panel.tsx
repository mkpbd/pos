import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Link } from 'react-router'
import { ArrowRightIcon, BotOffIcon, Loader2Icon, SendHorizontalIcon } from 'lucide-react'
import { PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { AI_PERMISSIONS, MAX_QUESTION_LENGTH, aiEnabledFor, useAskMutation, useLastAnswer, type AnswerReport, type AskAnswer, type ToolUse } from '@/features/ai/api'
import { AiBranchSelect, AiErrorAlert } from '@/features/ai/components/ai-states'
import { SafeMarkdown } from '@/features/ai/components/safe-markdown'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { ReportTable } from '@/features/reports/components/report-table'
import { displayText } from '@/features/reports/format'
import { useT } from '@/i18n/use-i18n'

/** Starting points in the screen's language, the last one in the other (questions are sent as typed). */
const EXAMPLE_QUESTIONS = ['ai.ask.example1', 'ai.ask.example2', 'ai.ask.example3', 'ai.ask.example4', 'ai.ask.example5'] as const

const numberFormat = new Intl.NumberFormat('en-US')

/** Ask tab: one question at a time, answered from the organization's reports. */
export function AskPanel() {
  const me = useAuth()
  const t = useT()
  const ask = useAskMutation()
  // RD-01: coming back (e.g. from the answer's report) shows the last answer again.
  const last = useLastAnswer()
  const [question, setQuestion] = useState(() => last?.question ?? '')
  const [branchId, setBranchId] = useState<string | null>(() => last?.branch_id ?? null)
  const [asked, setAsked] = useState<string | null>(() => last?.question ?? null)
  const answer = ask.data ?? (ask.isIdle ? last?.answer : undefined)
  const [validation, setValidation] = useState<string | null>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const id = useId()

  if (!aiEnabledFor(me)) return <PagePart id="ask"><AskUnavailable /></PagePart>

  const submit = (text: string) => {
    const trimmed = text.trim()
    if (trimmed.length < 2) {
      setValidation(t('ai.ask.empty'))
      inputRef.current?.focus()
      return
    }
    if (trimmed.length > MAX_QUESTION_LENGTH) {
      setValidation(t('ai.ask.tooLong', { max: MAX_QUESTION_LENGTH }))
      return
    }
    setValidation(null)
    setAsked(trimmed)
    ask.mutate({ question: trimmed, branch_id: branchId })
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!ask.isPending) submit(question)
  }

  // Enter sends, Shift+Enter adds a line. Never while an input method (e.g. Bangla) is composing.
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      if (!ask.isPending) submit(question)
    }
  }

  const askExample = (text: string) => {
    setQuestion(text)
    if (!ask.isPending) submit(text)
  }

  return (
    <PageLayout className="flex flex-col gap-6">
      <PagePart id="ask">
        <Card>
          <CardHeader>
            <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('ai.ask.title'))}</h2></CardTitle>}</PageItem>
            <PageItem id="intro">{(words) => <CardDescription>{words(t('ai.ask.description'))}</CardDescription>}</PageItem>
          </CardHeader>
          <CardContent>
            <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3" aria-label={t('ai.ask.form')}>
              <PageItem id="question">
                {(words, help) => (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${id}-question`}>{words(t('ai.ask.question'))}</Label>
                    <Textarea
                      id={`${id}-question`}
                      ref={inputRef}
                      rows={3}
                      lang="mul"
                      dir="auto"
                      value={question}
                      maxLength={MAX_QUESTION_LENGTH}
                      placeholder={t('ai.ask.placeholder')}
                      aria-invalid={validation ? true : undefined}
                      aria-describedby={`${id}-hint`}
                      onChange={(e) => {
                        setQuestion(e.target.value)
                        if (validation) setValidation(null)
                      }}
                      onKeyDown={onKeyDown}
                    />
                    <p id={`${id}-hint`} className={validation ? 'text-sm text-destructive' : 'text-xs text-muted-foreground'}>
                      {validation ?? help(t('ai.ask.hint'))}
                    </p>
                  </div>
                )}
              </PageItem>
              <PageItems className="flex flex-wrap items-end justify-between gap-3">
                <PageItem id="branch_id">{(words) => <AiBranchSelect id={`${id}-branch`} label={words(t('ai.branch'))} value={branchId} onChange={setBranchId} />}</PageItem>
                <PageItem id="submit">
                  {(words) => (
                    <Button type="submit" disabled={ask.isPending} className="ml-auto">
                      {ask.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <SendHorizontalIcon data-icon="inline-start" />}
                      {words(t('ai.ask.submit'))}
                    </Button>
                  )}
                </PageItem>
              </PageItems>
            </form>
            <PageItem id="examples">
              {(words) => (
                <div className="mt-4 flex flex-col gap-2">
                  <p className="text-xs font-medium text-muted-foreground" id={`${id}-examples`}>{words(t('ai.ask.examples'))}</p>
                  <ul className="flex flex-wrap gap-2" aria-labelledby={`${id}-examples`}>
                    {EXAMPLE_QUESTIONS.map((key) => t(key)).map((q) => (
                      <li key={q}>
                        <Button type="button" variant="outline" size="sm" className="h-auto min-h-8 py-1 text-left whitespace-normal" disabled={ask.isPending} onClick={() => askExample(q)}>
                          {q}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </PageItem>
          </CardContent>
        </Card>
      </PagePart>

      {/* Answers are announced to screen readers when they arrive. */}
      <PagePart id="answer">
        <section aria-label={t('ai.ask.answerSection')} aria-live="polite" aria-busy={ask.isPending} className="flex flex-col gap-4">
          {ask.isPending ? (
            <div role="status" className="flex items-center gap-2 rounded-lg border p-4 text-sm text-muted-foreground">
              <Loader2Icon className="size-4 animate-spin" aria-hidden /> {t('ai.ask.thinking')}
            </div>
          ) : ask.isError ? (
            <AiErrorAlert error={ask.error} />
          ) : answer && asked ? (
            <AnswerCard question={asked} answer={answer} />
          ) : null}
        </section>
      </PagePart>
    </PageLayout>
  )
}

function AskUnavailable() {
  const can = useCan()
  const t = useT()
  return (
    <div role="note" data-testid="ask-unavailable" className="flex gap-3 rounded-lg border border-dashed p-6 text-sm">
      <BotOffIcon className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
      <div className="flex flex-col gap-1">
        <p className="font-medium">{t('ai.ask.off.title')}</p>
        <p className="text-muted-foreground">{t('ai.ask.off.text')} {can(AI_PERMISSIONS.insights) ? t('ai.ask.off.insights') : ''}</p>
        {can(AI_PERMISSIONS.manage) && <p><Link to="/organization#ai-settings" className="font-medium underline underline-offset-4">{t('ai.off.turnOn')}</Link></p>}
      </div>
    </div>
  )
}

function AnswerCard({ question, answer }: { question: string; answer: AskAnswer }) {
  const me = useAuth()
  const t = useT()
  return (
    <Card data-testid="ai-answer">
      <CardHeader>
        <PageItem id="heading">{(words) => <CardTitle><h2 className="text-base">{words(t('ai.answer.title'))}</h2></CardTitle>}</PageItem>
        <PageItem id="intro"><CardDescription dir="auto">{t('ai.answer.youAsked', { question })}</CardDescription></PageItem>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {answer.answer ? <SafeMarkdown text={answer.answer} /> : <p className="text-sm text-muted-foreground">{t('ai.answer.empty')}</p>}
        {answer.truncated && <p className="text-xs text-muted-foreground">{t('ai.answer.truncated')}</p>}
        {answer.report && <AnswerReportView report={answer.report} timeZone={me.organization?.timezone} currency={me.organization?.base_currency} />}
        {answer.tools_used.length > 0 && <PageItem id="tools"><ToolsUsed tools={answer.tools_used} /></PageItem>}
        {answer.usage && (
          <PageItem id="usage">
            <p className="text-xs text-muted-foreground" data-testid="ai-usage">
              {t('ai.answer.usage', { input: numberFormat.format(answer.usage.input_tokens), output: numberFormat.format(answer.usage.output_tokens) })}
            </p>
          </PageItem>
        )}
      </CardContent>
    </Card>
  )
}

function AnswerReportView({ report, timeZone, currency }: { report: AnswerReport; timeZone?: string; currency?: string }) {
  const can = useCan()
  const t = useT()
  const canOpen = can('reports.view') || can('reports.financial')
  const { link } = report
  if (report.columns.length === 0) return null
  const more = report.total_rows !== null && report.total_rows > report.rows.length
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{report.title}</h3>
        {canOpen && link && (
          <PageItem id="open_report">
            {(words) => (
              <Button asChild variant="outline" size="sm">
                <Link to={link}>{words(t('ai.answer.openReport'))} <ArrowRightIcon data-icon="inline-end" /></Link>
              </Button>
            )}
          </PageItem>
        )}
      </div>
      {report.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('ai.answer.noRows')}</p>
      ) : (
        <ReportTable title={report.title} columns={report.columns} rows={report.rows} totals={report.totals} sort={null} onSort={() => undefined} timeZone={timeZone} note={currency ? t('ai.answer.amountsIn', { currency }) : undefined} />
      )}
      <p className="text-xs text-muted-foreground">
        {currency ? t('ai.answer.amountsInSentence', { currency }) : ''}
        {more ? t('ai.answer.showingOf', { shown: String(report.rows.length), total: String(report.total_rows) }) : report.rows.length >= 50 ? t('ai.answer.showing', { shown: String(report.rows.length) }) : ''}
      </p>
    </div>
  )
}

function paramText(value: unknown): string {
  if (Array.isArray(value)) return value.map(paramText).join(', ')
  if (value !== null && typeof value === 'object') return displayText(value)
  return value === null || value === undefined || value === '' ? '—' : String(value)
}

function ToolsUsed({ tools }: { tools: ToolUse[] }) {
  const t = useT()
  return (
    <details className="group rounded-md border px-3 py-2 text-sm" data-testid="ai-tools-used">
      <summary className="cursor-pointer font-medium select-none">
        {t('ai.tools.summary', { count: tools.length })}
      </summary>
      <ul className="mt-2 flex flex-col gap-2">
        {tools.map((tool, i) => (
          <li key={i} className="flex flex-col gap-1">
            <span className="flex flex-wrap items-center gap-2">
              <code className="w-fit rounded bg-muted px-1 py-0.5 font-mono text-xs">{tool.name}</code>
              {!tool.ok && <Badge variant="warning">{t('ai.tools.notRun')}</Badge>}
            </span>
            {Object.keys(tool.params).length > 0 && (
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                {Object.entries(tool.params).map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="font-mono">{k}</dt>
                    <dd className="break-all">{paramText(v)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">{t('ai.tools.note')}</p>
    </details>
  )
}
