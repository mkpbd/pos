import { useId, useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangleIcon, CheckIcon, SearchIcon, XIcon } from 'lucide-react'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { RichTextEditor } from '@/features/content/components/rich-text-editor'
import { ApiError } from '@/lib/api/client'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import {
  useAiBatchesQuery,
  useAiDraftsQuery,
  useApproveDraftMutation,
  useApproveManyMutation,
  useRejectDraftMutation,
  type AiBatch,
  type AiDraft,
  type DraftFilters,
  type DraftStatus,
} from './api'
import { approveSkipText, describeAiHelpError, draftErrorText, fieldLabel, fieldLimit, formatShortDate, htmlToPlain, languageLabel, MAX_APPROVE_MANY, subjectLabel, SUBJECTS, type AiSubject } from './model'
import { AiHelpErrorAlert } from './parts'
import { useT } from '@/i18n/use-i18n'

const ALL = 'all'

const STATUS_VARIANT: Record<DraftStatus, 'warning' | 'success' | 'outline' | 'destructive' | 'info'> = {
  pending: 'warning',
  stale: 'info',
  approved: 'success',
  rejected: 'outline',
  failed: 'destructive',
}
const DRAFT_STATUSES = Object.keys(STATUS_VARIANT) as DraftStatus[]

const reviewable = (d: AiDraft) => d.status === 'pending' || d.status === 'stale'

/** Product / category description is HTML (edited with the rich text editor); everything else is plain text. */
const isHtmlField = (subject: AiSubject, field: string) => field === 'description_html' || (field === 'description' && subject !== 'brand')

const batchLabel = (b: AiBatch) => `${subjectLabel(b.subject)} · ${b.created_at ? formatShortDate(new Date(b.created_at), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : b.id.slice(0, 8)}`

/** Drafts the AI wrote: filters, search, bulk approve and the review drawer. */
export function DraftsList({ canManage, batchFilter, onBatchFilter }: { canManage: boolean; batchFilter: string | null; onBatchFilter: (id: string | null) => void }) {
  const t = useT()
  const id = useId()
  const [status, setStatus] = useState<DraftFilters['status']>('pending')
  const [subject, setSubject] = useState<DraftFilters['subject']>(ALL)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<string[]>([])
  const [confirming, setConfirming] = useState(false)
  const [open, setOpen] = useState<AiDraft | null>(null)
  const term = useDebouncedValue(search.trim())
  const filters: DraftFilters = { status, subject, batch_id: batchFilter, search: term, page }
  const drafts = useAiDraftsQuery(filters)
  const batches = useAiBatchesQuery()
  const approveMany = useApproveManyMutation()

  const reset = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v)
    setPage(1)
    setSelected([])
  }

  const rows = drafts.data?.items ?? []
  const selectable = canManage ? rows.filter((d) => d.status === 'pending') : []
  const allSelected = selectable.length > 0 && selectable.every((d) => selected.includes(d.id))

  const runApproveMany = () => {
    const ids = selected.slice(0, MAX_APPROVE_MANY)
    approveMany.mutate(ids, {
      onSuccess: (result) => {
        setConfirming(false)
        setSelected([])
        if (result.approved > 0) toast.success(t('aiHelp.drafts.approved', { count: result.approved }))
        if (result.skipped.length > 0) {
          const name = (draftId: string) => rows.find((d) => d.id === draftId)?.subject_name ?? t('aiHelp.drafts.aDraft')
          toast.message(t('aiHelp.drafts.leftOut', { count: result.skipped.length }), {
            description: result.skipped.map((s) => `${name(s.id)}: ${approveSkipText(s.reason)}.`).join(' '),
          })
        }
      },
      onError: (error) => {
        setConfirming(false)
        toast.error(describeAiHelpError(error).message)
      },
    })
  }

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-4">
      <h2 id={`${id}-title`} className="text-base font-semibold">{t('aiHelp.drafts.title')}</h2>
      <div className="flex flex-wrap items-end gap-3">
        <div className="relative w-full max-w-xs">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label={t('aiHelp.drafts.searchLabel')} placeholder={t('aiHelp.drafts.searchPlaceholder')} className="pl-8" value={search} onChange={(e) => reset(setSearch)(e.target.value)} />
        </div>
        <Select value={status} onValueChange={(v) => reset(setStatus)(v as DraftFilters['status'])}>
          <SelectTrigger aria-label={t('aiHelp.drafts.filterStatus')} className="w-48"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('aiHelp.drafts.allStatuses')}</SelectItem>
            {DRAFT_STATUSES.map((s) => <SelectItem key={s} value={s}>{t(`aiHelp.drafts.status.${s}`)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={subject} onValueChange={(v) => reset(setSubject)(v as DraftFilters['subject'])}>
          <SelectTrigger aria-label={t('aiHelp.drafts.filterKind')} className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('aiHelp.drafts.everything')}</SelectItem>
            {SUBJECTS.map((s) => <SelectItem key={s} value={s}>{subjectLabel(s)}</SelectItem>)}
          </SelectContent>
        </Select>
        {(batches.data?.length ?? 0) > 0 && (
          <Select value={batchFilter ?? ALL} onValueChange={(v) => reset(onBatchFilter)(v === ALL ? null : v)}>
            <SelectTrigger aria-label={t('aiHelp.drafts.filterRun')} className="w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('aiHelp.drafts.allRuns')}</SelectItem>
              {batches.data?.map((b) => <SelectItem key={b.id} value={b.id}>{batchLabel(b)}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>

      {selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2" role="region" aria-label={t('aiHelp.drafts.bulk')}>
          <span className="px-1 text-sm font-medium" aria-live="polite">{t('aiHelp.drafts.selected', { count: selected.length })}</span>
          <Button size="sm" onClick={() => setConfirming(true)}><CheckIcon data-icon="inline-start" /> {t('aiHelp.drafts.approveSelected')}</Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected([])}>{t('aiHelp.drafts.clear')}</Button>
        </div>
      )}

      {drafts.isPending ? (
        <LoadingState rows={4} label={t('aiHelp.drafts.loading')} />
      ) : drafts.isError ? (
        <ErrorState error={drafts.error} onRetry={() => drafts.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={status === 'pending' ? t('aiHelp.drafts.emptyPending') : t('aiHelp.drafts.empty')}
          description={term ? t('aiHelp.drafts.tryAnother') : canManage && status === 'pending' ? t('aiHelp.drafts.useWrite') : undefined}
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label={t('aiHelp.drafts.tableLabel')}>
              <TableHeader>
                <TableRow>
                  {canManage && (
                    <TableHead className="w-10">
                      <Checkbox
                        aria-label={t('aiHelp.drafts.selectAll')}
                        disabled={selectable.length === 0}
                        checked={allSelected ? true : selectable.some((d) => selected.includes(d.id)) ? 'indeterminate' : false}
                        onCheckedChange={(v) => setSelected(v === true ? [...new Set([...selected, ...selectable.map((d) => d.id)])] : selected.filter((x) => !selectable.some((d) => d.id === x)))}
                      />
                    </TableHead>
                  )}
                  <TableHead>{t('aiHelp.drafts.col.name')}</TableHead>
                  <TableHead className="hidden sm:table-cell">{t('aiHelp.drafts.col.language')}</TableHead>
                  <TableHead className="hidden md:table-cell">{t('aiHelp.drafts.col.texts')}</TableHead>
                  <TableHead>{t('aiHelp.drafts.col.status')}</TableHead>
                  <TableHead className="text-right"><span className="sr-only">{t('aiHelp.drafts.col.actions')}</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((d) => {
                  const isSelected = selected.includes(d.id)
                  return (
                    <TableRow key={d.id} data-state={isSelected ? 'selected' : undefined} data-testid={`draft-${d.id}`}>
                      {canManage && (
                        <TableCell>
                          {d.status === 'pending' && (
                            <Checkbox aria-label={t('aiHelp.drafts.select', { name: d.subject_name, language: languageLabel(d.language) })} checked={isSelected} onCheckedChange={(v) => setSelected(v === true ? [...selected, d.id] : selected.filter((x) => x !== d.id))} />
                          )}
                        </TableCell>
                      )}
                      <TableCell>
                        <span className="font-medium">{d.subject_name}</span>
                        <span className="block text-xs text-muted-foreground">{subjectLabel(d.subject, true)}<span className="sm:hidden"> · {languageLabel(d.language)}</span></span>
                      </TableCell>
                      <TableCell className="hidden sm:table-cell">{languageLabel(d.language)}</TableCell>
                      <TableCell className="hidden text-sm text-muted-foreground md:table-cell">{d.fields.map((f) => fieldLabel(f.field)).join(', ') || '—'}</TableCell>
                      <TableCell>
                        <Badge variant={STATUS_VARIANT[d.status]}>
                          {d.status === 'stale' && <AlertTriangleIcon aria-hidden data-icon="inline-start" />}
                          {t(`aiHelp.drafts.status.${d.status}`)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" variant="outline" onClick={() => setOpen(d)} aria-label={t(canManage && reviewable(d) ? 'aiHelp.drafts.reviewName' : 'aiHelp.drafts.viewName', { name: d.subject_name, language: languageLabel(d.language) })}>
                          {canManage && reviewable(d) ? t('aiHelp.drafts.review') : t('aiHelp.drafts.view')}
                        </Button>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          {drafts.data.pagination && <PaginationBar pagination={drafts.data.pagination} onPageChange={(p) => { setPage(p); setSelected([]) }} />}
        </>
      )}

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('aiHelp.drafts.confirmTitle', { count: Math.min(selected.length, MAX_APPROVE_MANY) })}
        description={`${t('aiHelp.drafts.confirmText')}${selected.length > MAX_APPROVE_MANY ? t('aiHelp.drafts.confirmLimit', { max: MAX_APPROVE_MANY }) : ''}`}
        confirmLabel={t('aiHelp.drafts.approve')}
        destructive={false}
        pending={approveMany.isPending}
        onConfirm={runApproveMany}
      />

      {open && <DraftReviewSheet key={open.id} draft={open} canManage={canManage} onClose={() => setOpen(null)} />}
    </section>
  )
}

type FieldState = { use: boolean; value: string; edited: boolean }

/** One draft side by side with the current texts: each text can be edited or left out; Approve / Reject. */
export function DraftReviewSheet({ draft, canManage, onClose }: { draft: AiDraft; canManage: boolean; onClose: () => void }) {
  const t = useT()
  const id = useId()
  const editable = canManage && reviewable(draft)
  const [fields, setFields] = useState<Record<string, FieldState>>(() =>
    Object.fromEntries(draft.fields.map((f) => [f.field, { use: f.proposed.trim() !== '', value: f.proposed, edited: false }])),
  )
  const [stale, setStale] = useState(draft.stale)
  const approve = useApproveDraftMutation()
  const reject = useRejectDraftMutation()
  const lang = draft.language
  const busy = approve.isPending || reject.isPending

  const over = draft.fields.filter((f) => {
    const limit = fieldLimit(draft.subject, f.field)
    const state = fields[f.field]
    return limit !== null && state?.use && state.value.length > limit
  })
  const chosen = draft.fields.filter((f) => fields[f.field]?.use && fields[f.field]!.value.trim() !== '')

  const runApprove = (force: boolean) => {
    const payload = Object.fromEntries(chosen.map((f) => [f.field, fields[f.field]!.value]))
    approve.mutate(
      { id: draft.id, fields: payload, force },
      {
        onSuccess: () => {
          toast.success(t('aiHelp.review.saved', { count: chosen.length, name: draft.subject_name }))
          onClose()
        },
        onError: (error) => {
          if (error instanceof ApiError && error.code === 'DRAFT_STALE') setStale(true)
        },
      },
    )
  }

  const runReject = () =>
    reject.mutate(draft.id, {
      onSuccess: () => {
        toast.success(t('aiHelp.review.rejected', { name: draft.subject_name }))
        onClose()
      },
    })

  const error = approve.error ?? reject.error
  const showError = error && !(error instanceof ApiError && error.code === 'DRAFT_STALE')

  return (
    <Sheet open onOpenChange={(o) => { if (!o) onClose() }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-3xl">
        <SheetHeader>
          <SheetTitle>{draft.subject_name}</SheetTitle>
          <SheetDescription>
            {subjectLabel(draft.subject, true)} · {languageLabel(draft.language)} · {t(`aiHelp.drafts.status.${draft.status}`)}.{' '}
            {editable ? t('aiHelp.review.editable') : t('aiHelp.review.byAi')}
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-5 px-4">
          {draft.status === 'failed' && (
            <p role="note" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">{draftErrorText(draft.error)}</p>
          )}
          {editable && stale && (
            <div role="alert" className="flex gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm" data-testid="stale-warning">
              <AlertTriangleIcon className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
              <div className="flex flex-col gap-2">
                <p className="font-medium">{t('aiHelp.review.staleTitle')}</p>
                <p className="text-muted-foreground">{t('aiHelp.review.staleText')}</p>
              </div>
            </div>
          )}

          {draft.fields.map((f) => {
            const state = fields[f.field] ?? { use: false, value: f.proposed, edited: false }
            const limit = fieldLimit(draft.subject, f.field)
            const html = isHtmlField(draft.subject, f.field)
            const label = fieldLabel(f.field)
            const tooLong = limit !== null && state.value.length > limit
            const update = (value: string) => setFields((all) => ({ ...all, [f.field]: { ...state, value, edited: true } }))
            const fid = `${id}-${f.field}`
            return (
              <fieldset key={f.field} className="flex flex-col gap-2 rounded-lg border p-3" data-testid={`review-field-${f.field}`}>
                <legend className="px-1 text-sm font-semibold">{label}</legend>
                {editable && (
                  <div className="flex items-center gap-2">
                    <Checkbox id={`${fid}-use`} checked={state.use} onCheckedChange={(v) => setFields((all) => ({ ...all, [f.field]: { ...state, use: v === true } }))} />
                    <Label htmlFor={`${fid}-use`} className="font-normal">{t('aiHelp.review.useNew', { field: label.toLowerCase() })}</Label>
                  </div>
                )}
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-muted-foreground" id={`${fid}-current-label`}>{t('aiHelp.review.now')}{f.changed && t('aiHelp.review.changed')}</span>
                    <div aria-labelledby={`${fid}-current-label`} role="group" lang={lang} className="min-h-10 rounded-md bg-muted/50 p-2 text-sm whitespace-pre-line">
                      {f.current && f.current.trim() !== '' ? (html ? htmlToPlain(f.current) : f.current) : <span className="text-muted-foreground">{t('aiHelp.review.empty')}</span>}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`${fid}-proposed`} className="text-xs font-medium text-muted-foreground">{t('aiHelp.review.written')}{state.edited && t('aiHelp.review.edited')}</Label>
                    {editable && html ? (
                      <RichTextEditor id={`${fid}-proposed`} label={t('aiHelp.review.newField', { field: label.toLowerCase() })} value={state.value} onChange={update} lang={lang} />
                    ) : editable ? (
                      <Textarea
                        id={`${fid}-proposed`}
                        lang={lang}
                        rows={f.field === 'seo_title' ? 2 : 4}
                        value={state.value}
                        aria-invalid={tooLong ? true : undefined}
                        aria-describedby={limit !== null ? `${fid}-count` : undefined}
                        onChange={(e) => update(e.target.value)}
                      />
                    ) : (
                      <div id={`${fid}-proposed`} lang={lang} className="min-h-10 rounded-md border p-2 text-sm whitespace-pre-line">{html ? htmlToPlain(state.value) : state.value}</div>
                    )}
                    {limit !== null && (
                      <p id={`${fid}-count`} className={tooLong ? 'text-xs font-medium text-destructive' : 'text-xs text-muted-foreground'}>
                        {t('aiHelp.review.count', { count: String(state.value.length), max: String(limit) })}{tooLong && t('aiHelp.review.tooLong')}
                      </p>
                    )}
                  </div>
                </div>
              </fieldset>
            )
          })}

          {draft.missing_info.length > 0 && (
            <div className="flex flex-col gap-1 rounded-lg border border-dashed p-3 text-sm">
              <p className="font-medium">{t('aiHelp.review.thingsToAdd')}</p>
              <p className="text-muted-foreground">{t('aiHelp.review.thingsToAddText')}</p>
              <ul className="list-disc pl-5">{draft.missing_info.map((m) => <li key={m}>{m}</li>)}</ul>
            </div>
          )}

          {showError && <AiHelpErrorAlert error={error} />}
        </div>

        {editable && (
          <SheetFooter className="flex-row flex-wrap justify-end gap-2">
            {over.length > 0 && <p className="w-full text-sm text-destructive">{t('aiHelp.review.fieldTooLong', { field: fieldLabel(over[0]!.field) })}</p>}
            <Button variant="outline" disabled={busy} onClick={runReject}><XIcon data-icon="inline-start" /> {t('aiHelp.review.reject')}</Button>
            <Button disabled={busy || chosen.length === 0 || over.length > 0} onClick={() => runApprove(stale)}>
              <CheckIcon data-icon="inline-start" /> {stale ? t('aiHelp.review.approveAnyway') : chosen.length === draft.fields.length ? t('aiHelp.review.approve') : t('aiHelp.review.approveSome', { count: chosen.length })}
            </Button>
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  )
}
