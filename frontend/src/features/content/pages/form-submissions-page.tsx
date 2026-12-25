import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { ArchiveIcon, ArchiveRestoreIcon, MailIcon, MailOpenIcon, SearchIcon, Trash2Icon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ExportMenu } from '@/components/common/export-menu'
import { PageItem, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { ContentHeader } from '@/features/content/components/content-header'
import {
  filtersFromSearchParams,
  filtersToSearchParams,
  formatSubmissionValue,
  replyMailto,
  submissionSummary,
  toListParams,
  type FormSubmissionFilters,
} from '@/features/content/form-submissions'
import {
  FORM_SUBMISSION_STATUS_LABELS,
  formKey,
  useDeleteFormSubmissionMutation,
  useFormSubmissionQuery,
  useFormSubmissionsQuery,
  useFormsQuery,
  useSetFormSubmissionStatusMutation,
  type FormSubmission,
  type FormSubmissionStatus,
  type FormSummary,
} from '@/features/content/forms-api'
import { formatDateTime } from '@/features/web-orders/orders'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import { useDebouncedValue } from '@/lib/use-debounced-value'

const ALL = 'all'
const STATUS_BADGE: Record<FormSubmissionStatus, 'info' | 'secondary' | 'outline'> = { new: 'info', read: 'secondary', archived: 'outline' }

function StatusBadge({ status }: { status: FormSubmissionStatus }) {
  const t = useT()
  return <Badge variant={STATUS_BADGE[status]}>{t(FORM_SUBMISSION_STATUS_LABELS[status])}</Badge>
}

// ── Forms list ───────────────────────────────────────────────────────────────

function FormsList({ forms, selected, onSelect }: { forms: FormSummary[]; selected: string; onSelect: (key: string) => void }) {
  const t = useT()
  const totalNew = forms.reduce((sum, f) => sum + f.new, 0)
  const item = (key: string, title: string, sub: string | null, counts: string, active: boolean) => (
    <li key={key || ALL}>
      <button
        type="button"
        aria-pressed={active}
        onClick={() => onSelect(key)}
        className={cn(
          'flex w-full flex-col items-start gap-0.5 rounded-md px-3 py-2 text-left text-sm transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
          active && 'bg-accent font-medium',
        )}
      >
        <span className="w-full truncate">{title}</span>
        {sub && <span className="w-full truncate text-xs font-normal text-muted-foreground">{sub}</span>}
        <span className="text-xs font-normal text-muted-foreground">{counts}</span>
      </button>
    </li>
  )

  return (
    <ul className="flex flex-col gap-1" aria-label={t('content.forms.forms')}>
      {item('', t('content.forms.allForms'), null, t('content.forms.newCount', { count: String(totalNew) }), selected === '')}
      {forms.map((f) => {
        const key = formKey(f)
        return item(key, f.title, f.document_title ?? null, t('content.forms.counts', { new: String(f.new), total: String(f.total) }), selected === key)
      })}
    </ul>
  )
}

// ── Detail ───────────────────────────────────────────────────────────────────

function SubmissionDetail({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const t = useT()
  const can = useCan()
  const timeZone = useAuth().organization?.timezone
  const { data, error, isPending, refetch } = useFormSubmissionQuery(id)
  const setStatus = useSetFormSubmissionStatusMutation()
  const remove = useDeleteFormSubmissionMutation()
  const [confirming, setConfirming] = useState(false)

  if (isPending) {
    return (
      <>
        <SheetHeader>
          <SheetTitle>{t('content.forms.submission')}</SheetTitle>
          <SheetDescription className="sr-only">{t('content.forms.loadingSr')}</SheetDescription>
        </SheetHeader>
        <div className="px-4">
          <LoadingState rows={4} label={t('content.forms.loadingOne')} />
        </div>
      </>
    )
  }
  if (error) {
    return (
      <>
        <SheetHeader>
          <SheetTitle>{t('content.forms.submission')}</SheetTitle>
          <SheetDescription className="sr-only">{t('content.forms.loadFailedSr')}</SheetDescription>
        </SheetHeader>
        <div className="px-4">
          <ErrorState error={error} onRetry={() => refetch()} title={t('content.forms.loadFailed')} />
        </div>
      </>
    )
  }

  const submission = data
  const mailto = replyMailto(submission)
  const received = formatDateTime(submission.created_at, timeZone)
  const change = (status: FormSubmissionStatus, message: string) =>
    setStatus.mutate({ id: submission.id, status }, { onSuccess: () => toast.success(message), onError: (e) => toast.error(errorMessage(e)) })

  return (
    <>
      <SheetHeader>
        <SheetTitle>{submission.form_title}</SheetTitle>
        <SheetDescription>
          {t('content.forms.received', { date: received })}
          {submission.document_title ? ` · ${submission.document_title}` : ''}
        </SheetDescription>
      </SheetHeader>
      <div className="flex flex-col gap-5 overflow-y-auto px-4 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={submission.status} />
          {submission.read_at && submission.status !== 'new' && (
            <span className="text-xs text-muted-foreground">
              {submission.read_by?.name
                ? t('content.forms.readBy', { date: formatDateTime(submission.read_at, timeZone), name: submission.read_by.name })
                : t('content.forms.readAt', { date: formatDateTime(submission.read_at, timeZone) })}
            </span>
          )}
        </div>

        {submission.reply_to && (
          <div className="flex flex-col gap-2 rounded-md border p-3">
            <span className="text-xs text-muted-foreground">{t('content.forms.replyTo')}</span>
            <span className="text-sm break-all select-all" data-testid="reply-to">{submission.reply_to}</span>
            {mailto && (
              <Button asChild variant="outline" size="sm" className="self-start">
                <a href={mailto}>
                  <MailIcon data-icon="inline-start" /> {t('content.replyByEmail')}
                </a>
              </Button>
            )}
          </div>
        )}

        <dl className="flex flex-col gap-3" aria-label={t('content.forms.answers')}>
          {submission.fields.map((field) => (
            <div key={field.id} className="flex flex-col gap-0.5">
              <dt className="text-xs font-medium text-muted-foreground">{field.label}</dt>
              <dd className="text-sm break-words whitespace-pre-line">{formatSubmissionValue(submission.values[field.id])}</dd>
            </div>
          ))}
        </dl>

        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t pt-3 text-xs text-muted-foreground">
          {submission.page_path && (
            <>
              <dt>{t('content.forms.sentFrom')}</dt>
              <dd className="break-all">{submission.page_path}</dd>
            </>
          )}
          {submission.locale && (
            <>
              <dt>{t('content.forms.language')}</dt>
              <dd>{submission.locale === 'bn' ? t('content.forms.language.bn') : submission.locale === 'en' ? t('content.forms.language.en') : submission.locale}</dd>
            </>
          )}
        </dl>

        {can('forms.manage') && (
          <div className="flex flex-wrap gap-2 border-t pt-4">
            {submission.status === 'new' && (
              <Button variant="outline" size="sm" disabled={setStatus.isPending} onClick={() => change('read', t('content.forms.markedRead'))}>
                <MailOpenIcon data-icon="inline-start" /> {t('content.forms.markRead')}
              </Button>
            )}
            {submission.status === 'read' && (
              <Button variant="outline" size="sm" disabled={setStatus.isPending} onClick={() => change('new', t('content.forms.markedNew'))}>
                <MailIcon data-icon="inline-start" /> {t('content.forms.markNew')}
              </Button>
            )}
            {submission.status === 'archived' ? (
              <Button variant="outline" size="sm" disabled={setStatus.isPending} onClick={() => change('read', t('content.forms.unarchived'))}>
                <ArchiveRestoreIcon data-icon="inline-start" /> {t('content.forms.unarchive')}
              </Button>
            ) : (
              <Button variant="outline" size="sm" disabled={setStatus.isPending} onClick={() => change('archived', t('content.forms.archived'))}>
                <ArchiveIcon data-icon="inline-start" /> {t('content.forms.archive')}
              </Button>
            )}
            <Button variant="destructive" size="sm" onClick={() => setConfirming(true)}>
              <Trash2Icon data-icon="inline-start" /> {t('content.delete')}
            </Button>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('content.forms.delete.title')}
        description={t('content.forms.delete.description', { form: submission.form_title, date: received })}
        confirmLabel={t('content.forms.delete.confirm')}
        pending={remove.isPending}
        onConfirm={() =>
          remove.mutate(submission.id, {
            onSuccess: () => {
              setConfirming(false)
              toast.success(t('content.forms.deleted'))
              onDeleted()
            },
            onError: (e) => toast.error(errorMessage(e)),
          })
        }
      />
    </>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────────

/** /content/forms[/:submissionId] — what visitors sent with the forms of the store builder (B8b). */
export function FormSubmissionsPage() {
  const t = useT()
  const { submissionId } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const timeZone = useAuth().organization?.timezone
  const [searchParams, setSearchParams] = useSearchParams()
  const filters = filtersFromSearchParams(searchParams)
  const [search, setSearch] = useState(filters.search)
  const debounced = useDebouncedValue(search, 300)
  const params = toListParams(filters, debounced)
  const forms = useFormsQuery()
  const submissions = useFormSubmissionsQuery(params)

  const update = (patch: Partial<FormSubmissionFilters>) => setSearchParams(filtersToSearchParams({ ...filters, page: 1, ...patch }), { replace: true })

  // The typed search reaches the address once it settles (the list already uses it).
  useEffect(() => {
    if (debounced.trim() === filters.search) return
    setSearchParams(filtersToSearchParams({ ...filters, search: debounced.trim(), page: 1 }), { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the settled search triggers this
  }, [debounced])

  const closeDetail = () => navigate(`/content/forms${location.search}`)
  const selectedForm = forms.data?.find((f) => formKey(f) === filters.form)
  const filtered = !!(filters.status || debounced.trim() || filters.from || filters.to)
  const statusCount = (s: FormSubmissionStatus) => submissions.data?.counts?.[s]
  const newCount = statusCount('new') ?? (filters.form ? selectedForm?.new : forms.data?.reduce((sum, f) => sum + f.new, 0))

  return (
    <div className="flex flex-col gap-6">
      <ContentHeader
        actions={
          <PageItem id="export">
            <ExportMenu
              list="formSubmissions"
              query={params}
              title={selectedForm ? t('content.forms.exportTitle', { form: selectedForm.title }) : undefined}
              disabled={!submissions.data?.items.length}
            />
          </PageItem>
        }
      />
      <PagePart id="table">
        <div className="grid gap-6 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <Card className="self-start">
            <CardHeader>
              <PageItem id="heading">{(words) => <CardTitle>{words(t('content.forms.forms'))}</CardTitle>}</PageItem>
              <PageItem id="note">{(words) => <CardDescription>{words(t('content.forms.formsDescription'))}</CardDescription>}</PageItem>
            </CardHeader>
            <CardContent>
              {forms.isPending ? (
                <LoadingState rows={3} label={t('content.forms.loadingForms')} />
              ) : forms.error ? (
                <ErrorState error={forms.error} onRetry={() => forms.refetch()} />
              ) : (
                <FormsList forms={forms.data} selected={filters.form} onSelect={(form) => update({ form })} />
              )}
            </CardContent>
          </Card>

          <Card className="min-w-0">
            <CardContent className="flex flex-col gap-4">
              <PageItem id="status_tabs">
                <Tabs value={filters.status ?? ALL} onValueChange={(v) => update({ status: v === ALL ? null : (v as FormSubmissionStatus) })}>
                  <TabsList aria-label={t('content.forms.statusTabs')}>
                    <TabsTrigger value={ALL}>{t('content.all')}</TabsTrigger>
                    <TabsTrigger value="new">{t('content.forms.status.new')}{newCount !== undefined ? ` (${newCount})` : ''}</TabsTrigger>
                    <TabsTrigger value="read">{t('content.forms.status.read')}</TabsTrigger>
                    <TabsTrigger value="archived">{t('content.forms.status.archived')}</TabsTrigger>
                  </TabsList>
                </Tabs>
              </PageItem>
              <div className="flex flex-wrap items-end gap-3">
                <PageItem id="search">
                  {(words) => (
                    <div className="relative min-w-48 flex-1">
                      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                      <Input className="pl-8" placeholder={words(t('content.forms.searchPlaceholder'))} aria-label={words(t('content.forms.search'))} value={search} onChange={(e) => setSearch(e.target.value)} />
                    </div>
                  )}
                </PageItem>
                <PageItem id="from">
                  {(words) => (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="forms-from">{words(t('content.forms.receivedFrom'))}</Label>
                      <Input id="forms-from" type="date" className="w-40" value={filters.from} max={filters.to || undefined} onChange={(e) => update({ from: e.target.value })} />
                    </div>
                  )}
                </PageItem>
                <PageItem id="to">
                  {(words) => (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="forms-to">{words(t('content.forms.to'))}</Label>
                      <Input id="forms-to" type="date" className="w-40" value={filters.to} min={filters.from || undefined} onChange={(e) => update({ to: e.target.value })} />
                    </div>
                  )}
                </PageItem>
                {filtered && (
                  <PageItem id="clear">
                    {(words) => (
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setSearch('')
                          setSearchParams(filtersToSearchParams({ form: filters.form, status: null, search: '', from: '', to: '', page: 1 }), { replace: true })
                        }}
                      >
                        <XIcon data-icon="inline-start" /> {words(t('content.forms.clearFilters'))}
                      </Button>
                    )}
                  </PageItem>
                )}
              </div>

              {submissions.isPending ? (
                <LoadingState rows={5} label={t('content.forms.loading')} />
              ) : submissions.error ? (
                <ErrorState error={submissions.error} onRetry={() => submissions.refetch()} />
              ) : submissions.data.items.length === 0 ? (
                <EmptyState
                  title={filtered ? t('content.forms.noMatch') : filters.form ? t('content.forms.noneForForm') : t('content.forms.none')}
                  description={filtered || filters.form ? undefined : t('content.forms.emptyHint')}
                />
              ) : (
                <>
                  <div className="overflow-x-auto rounded-md border">
                    <Table aria-label={t('content.forms.table')}>
                      <TableHeader>
                        <TableRow>
                          <TableHead column="received">{t('content.forms.receivedCol')}</TableHead>
                          <TableHead column="form" className="hidden md:table-cell">{t('content.forms.form')}</TableHead>
                          <TableHead column="answers">{t('content.forms.answers')}</TableHead>
                          <TableHead column="status">{t('content.status')}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {submissions.data.items.map((s: FormSubmission) => (
                          <TableRow key={s.id} data-state={s.id === submissionId ? 'selected' : undefined}>
                            <TableCell column="received" className="text-sm whitespace-nowrap">{formatDateTime(s.created_at, timeZone)}</TableCell>
                            <TableCell column="form" className="hidden text-sm md:table-cell">{s.form_title}</TableCell>
                            <TableCell column="answers" className="max-w-md">
                              <Link
                                to={`/content/forms/${s.id}${location.search}`}
                                className={cn('line-clamp-2 text-sm underline-offset-4 hover:underline', s.status === 'new' && 'font-medium')}
                              >
                                {submissionSummary(s)}
                              </Link>
                              <span className="text-xs text-muted-foreground md:hidden">{s.form_title}</span>
                            </TableCell>
                            <TableCell column="status">
                              <StatusBadge status={s.status} />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <PaginationBar pagination={submissions.data.pagination} onPageChange={(page) => setSearchParams(filtersToSearchParams({ ...filters, page }), { replace: true })} />
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </PagePart>

      <Sheet open={submissionId !== undefined} onOpenChange={(open) => !open && closeDetail()}>
        <SheetContent className="w-full sm:max-w-lg">
          {submissionId && <SubmissionDetail key={submissionId} id={submissionId} onDeleted={closeDetail} />}
        </SheetContent>
      </Sheet>
    </div>
  )
}
