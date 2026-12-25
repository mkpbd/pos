import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeftIcon, DownloadIcon, FileSpreadsheetIcon, FileTypeIcon, HistoryIcon, Loader2Icon, PlusIcon, UploadIcon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageHeader } from '@/components/common/page-header'
import { InDesignOrder, PageFields, PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCan } from '@/features/auth/use-auth'
import {
  downloadErrors,
  downloadTemplate,
  fileProblem,
  IMPORT_ACCEPT,
  IMPORT_STATUS,
  IMPORT_TYPES,
  useCancelImportMutation,
  useImportQuery,
  useImportsQuery,
  useImportTypesQuery,
  useRunImportMutation,
  useUploadImportMutation,
  type ImportRecord,
  type ImportStatus,
  type ImportTypeInfo,
  type ImportTypeKey,
} from '@/features/imports/api'
import { errorMessage } from '@/i18n/api-errors'
import { enumLabel } from '@/i18n/labels'
import { currentI18n, translate, useI18n, useT, type I18n } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { pageFrom, useBackTo, useListState, useUrlFilters } from '@/lib/use-url-filters'
import { cn } from '@/lib/utils'

const ALL = 'all'

/** What each type does, in the words staff use: `imports.hint.<type>`. */

/** Types where existing records may be updated (opening stock only adds; price updates only update). */
const HAS_UPDATE_OPTION: ImportTypeKey[] = ['products', 'customers', 'suppliers']

/** A type's name: the server's own words in English as before, `imports.type.<type>` in Bangla (a newer type as named). */
const typeLabel = ({ t, locale }: Pick<I18n, 't' | 'locale'>, type: ImportTypeKey, serverLabel?: string) =>
  serverLabel !== undefined && locale === 'en' ? serverLabel : enumLabel(t, 'imports.type', type, serverLabel ?? IMPORT_TYPES[type]?.label ?? type)

const n = (value: number | null | undefined) => (value ?? 0).toLocaleString('en-US')

function formatWhen(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const i18n = currentI18n()
  const options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }
  return i18n.locale === 'en' ? date.toLocaleString('en-GB', options) : i18n.dateTime(date, options)
}

async function download(run: () => Promise<{ filename: string }>) {
  try {
    const file = await run()
    toast.success(translate('common.export.downloaded', { file: file.filename }))
  } catch (e) {
    toast.error(e instanceof Error ? errorMessage(e) : translate('imports.downloadFailed'))
  }
}

function StatusBadge({ status }: { status: ImportStatus }) {
  const t = useT()
  const s = IMPORT_STATUS[status] ?? { label: status, variant: 'outline' as const }
  return <Badge variant={s.variant}>{enumLabel(t, 'imports.status', status, s.label)}</Badge>
}

// ——— History ———

export function ImportsPage() {
  const i18n = useI18n()
  const { t } = i18n
  // IE-03: filters and page live in the URL, so the way back from an import keeps them.
  const [url, setUrl] = useUrlFilters({ type: ALL, status: ALL, page: '1' })
  const type = Object.hasOwn(IMPORT_TYPES, url.type) ? url.type : ALL
  const status = Object.hasOwn(IMPORT_STATUS, url.status) ? url.status : ALL
  const page = pageFrom(url.page)
  const listState = useListState()
  const { data, error, isPending, refetch } = useImportsQuery({
    page,
    type: type === ALL ? undefined : (type as ImportTypeKey),
    status: status === ALL ? undefined : (status as ImportStatus),
  })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('imports.title')}
        description={t('imports.description')}
        actions={<PageItem id="create">{(words) => <Button asChild><Link to="/imports/new"><PlusIcon data-icon="inline-start" /> {words(t('imports.new'))}</Link></Button>}</PageItem>}
      />
      <PagePart id="filters">
        <PageItems className="flex flex-wrap gap-3">
          <PageItem id="type">
            <Select value={type} onValueChange={(v) => setUrl({ type: v, page: '1' })}>
              <SelectTrigger aria-label={t('imports.filter.type')} className="w-48"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('imports.filter.allTypes')}</SelectItem>
                {(Object.keys(IMPORT_TYPES) as ImportTypeKey[]).map((k) => <SelectItem key={k} value={k}>{typeLabel(i18n, k)}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="status">
            <Select value={status} onValueChange={(v) => setUrl({ status: v, page: '1' })}>
              <SelectTrigger aria-label={t('imports.filter.status')} className="w-48"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('imports.filter.allStatuses')}</SelectItem>
                {(Object.keys(IMPORT_STATUS) as ImportStatus[]).map((s) => <SelectItem key={s} value={s}>{enumLabel(t, 'imports.status', s, IMPORT_STATUS[s].label)}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
        </PageItems>
      </PagePart>

      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={5} label={t('imports.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          // UX-IE-01: a filter that finds nothing is not "no imports yet".
          type !== ALL || status !== ALL ? (
            <EmptyState title={t('imports.noMatch')} />
          ) : (
            <EmptyState title={t('imports.empty')} description={t('imports.emptyHint')} action={<Button asChild variant="outline"><Link to="/imports/new">{t('imports.start')}</Link></Button>} />
          )
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table aria-label={t('imports.table')}>
                <TableHeader>
                  <TableRow>
                    <TableHead column="file">{t('imports.col.file')}</TableHead>
                    <TableHead column="status">{t('imports.col.status')}</TableHead>
                    <TableHead column="rows" className="hidden text-right sm:table-cell">{t('imports.col.rows')}</TableHead>
                    <TableHead column="result" className="hidden md:table-cell">{t('imports.col.result')}</TableHead>
                    <TableHead column="by" className="hidden lg:table-cell">{t('imports.col.by')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((record) => (
                    <TableRow key={record.id}>
                      <TableCell column="file" className="max-w-[14rem]">
                        <Link to={`/imports/${record.id}`} state={listState} className="block truncate font-medium underline-offset-4 hover:underline">{record.file_name}</Link>
                        <div className="text-xs text-muted-foreground">{typeLabel(i18n, record.type)} · {formatWhen(record.created_at)}</div>
                      </TableCell>
                      <TableCell column="status"><StatusBadge status={record.status} /></TableCell>
                      <TableCell column="rows" className="hidden text-right font-mono text-sm sm:table-cell">{record.rows_total === null ? '—' : n(record.rows_total)}</TableCell>
                      <TableCell column="result" className="hidden text-sm md:table-cell">
                        {record.status === 'completed'
                          ? record.failed_rows
                            ? t('imports.result.doneFailed', { created: n(record.created), updated: n(record.updated), failed: n(record.failed_rows) })
                            : t('imports.result.done', { created: n(record.created), updated: n(record.updated) })
                          : record.status === 'validated'
                            ? t('imports.result.ready', { valid: n(record.rows_valid), errors: n(record.rows_error) })
                            : '—'}
                      </TableCell>
                      <TableCell column="by" className="hidden text-sm lg:table-cell">{record.created_by?.name ?? '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={(next) => setUrl({ page: String(next) })} /></PagePart>
          </>
        )}
      </PagePart>
    </div>
  )
}

// ——— New import ———

function ColumnsTable({ info }: { info: ImportTypeInfo }) {
  const i18n = useI18n()
  const { t } = i18n
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table aria-label={t('imports.columns.table', { label: typeLabel(i18n, info.type, info.label) })}>
        <TableHeader>
          <TableRow>
            <TableHead column="column">{t('imports.columns.column')}</TableHead>
            <TableHead column="required">{t('imports.columns.required')}</TableHead>
            <TableHead column="example">{t('imports.columns.example')}</TableHead>
            <TableHead column="help" className="min-w-[12rem]">{t('imports.columns.help')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {info.columns.map((c) => (
            <TableRow key={c.key}>
              <TableCell column="column">
                <div className="font-mono text-xs">{c.key}</div>
                {c.label !== c.key && <div className="text-xs text-muted-foreground">{c.label}</div>}
              </TableCell>
              <TableCell column="required">{c.required ? <Badge variant="soft">{t('imports.columns.required')}</Badge> : <span className="text-muted-foreground">{t('imports.columns.optional')}</span>}</TableCell>
              <TableCell column="example" className="font-mono text-xs">{c.example || '—'}</TableCell>
              <TableCell column="help" className="text-sm whitespace-normal">{c.help || '—'}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

/** Header problems answered by `POST /imports` (422 IMPORT_BAD_HEADERS). */
function HeaderProblems({ error }: { error: ApiError }) {
  const t = useT()
  const list = (key: string) => (Array.isArray(error.details[key]) ? (error.details[key] as unknown[]).map(String) : [])
  const missing = list('missing')
  const unknown = list('unknown')
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
      <p className="font-medium">{t('imports.headers.title')}</p>
      {missing.length > 0 && <p>{t('imports.headers.missing')} <span className="font-mono">{missing.join(', ')}</span></p>}
      {unknown.length > 0 && <p>{t('imports.headers.unknown')} <span className="font-mono">{unknown.join(', ')}</span></p>}
      <p className="text-muted-foreground">{t('imports.headers.hint')}</p>
    </div>
  )
}

export function NewImportPage() {
  const navigate = useNavigate()
  const i18n = useI18n()
  const { t } = i18n
  const [params, setParams] = useSearchParams()
  const types = useImportTypesQuery()
  const upload = useUploadImportMutation()
  const [file, setFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [updateExisting, setUpdateExisting] = useState(true)

  const requested = params.get('type')
  const selected = types.data?.find((t) => t.type === requested) ?? null
  const uploadError = upload.error instanceof ApiError ? upload.error : null

  const choose = (type: ImportTypeKey) => {
    setParams({ type }, { replace: true })
    upload.reset()
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!selected) return
    if (!file) {
      setFileError(t('imports.wizard.chooseFile'))
      return
    }
    const problem = fileProblem(file)
    if (problem) {
      setFileError(problem)
      return
    }
    upload.mutate(
      { type: selected.type, file, updateExisting: HAS_UPDATE_OPTION.includes(selected.type) ? updateExisting : undefined },
      {
        onSuccess: (record) => navigate(`/imports/${record.id}`),
        onError: (err) => {
          if (err instanceof ApiError && err.code === 'VALIDATION_FAILED') setFileError(err.fieldErrors.file?.[0] ?? err.fieldErrors.type?.[0] ?? err.message)
        },
      },
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <PageHeader
        title={t('imports.wizard.title')}
        description={t('imports.wizard.description')}
        actions={
          <PageItem id="past">
            {(words) => <Button asChild variant="outline"><Link to="/imports"><HistoryIcon data-icon="inline-start" /> {words(t('imports.wizard.past'))}</Link></Button>}
          </PageItem>
        }
      />

      <PagePart id="type">
        <Card>
          <CardHead title={t('imports.wizard.step1')} />
          <CardContent>
            {types.isPending ? (
              <LoadingState rows={2} label={t('imports.wizard.loadingTypes')} />
            ) : types.error ? (
              <ErrorState error={types.error} onRetry={() => types.refetch()} />
            ) : types.data.length === 0 ? (
              <EmptyState title={t('imports.wizard.noTypes')} description={t('imports.wizard.noTypesHint')} />
            ) : (
              <PageFields role="radiogroup" aria-label={t('imports.wizard.type')} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {types.data.map((info) => {
                  const active = selected?.type === info.type
                  return (
                    <PageItem key={info.type} id={info.type}>
                      {(words, help) => (
                        <label
                          className={cn('flex cursor-pointer flex-col gap-1 rounded-md border p-3 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring', active ? 'border-primary bg-primary/5' : 'hover:bg-muted/50')}
                        >
                          <span className="flex items-center gap-2 font-medium">
                            <input type="radio" name="import-type" className="accent-primary" aria-label={words(typeLabel(i18n, info.type, info.label))} aria-describedby={`import-type-${info.type}`} checked={active} onChange={() => choose(info.type)} />
                            {words(typeLabel(i18n, info.type, info.label))}
                          </span>
                          <span id={`import-type-${info.type}`} className="text-muted-foreground">{help(enumLabel(t, 'imports.hint', info.type, ''))}</span>
                        </label>
                      )}
                    </PageItem>
                  )
                })}
              </PageFields>
            )}
          </CardContent>
        </Card>
      </PagePart>

      {selected && (
        <>
          <PagePart id="template">
            <Card>
              <CardHeader>
                <PageItem id="heading">{(words) => <CardTitle>{words(t('imports.wizard.step2'))}</CardTitle>}</PageItem>
                <PageItem id="intro"><CardDescription>{t('imports.wizard.step2Description', { max: selected.max_rows.toLocaleString('en-US') })}</CardDescription></PageItem>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <PageItems className="flex flex-wrap gap-2">
                  <PageItem id="excel">{(words) => <Button variant="outline" onClick={() => download(() => downloadTemplate(selected.type, 'xlsx'))}><FileSpreadsheetIcon data-icon="inline-start" /> {words(t('imports.wizard.excelTemplate'))}</Button>}</PageItem>
                  <PageItem id="csv">{(words) => <Button variant="outline" onClick={() => download(() => downloadTemplate(selected.type, 'csv'))}><FileTypeIcon data-icon="inline-start" /> {words(t('imports.wizard.csvTemplate'))}</Button>}</PageItem>
                </PageItems>
                <ColumnsTable info={selected} />
              </CardContent>
            </Card>
          </PagePart>

          <PagePart id="upload">
            <Card>
              <CardHead title={t('imports.wizard.step3')} description={t('imports.wizard.step3Description')} />
              <CardContent>
                <form onSubmit={submit} noValidate className="flex flex-col gap-4">
                  <InDesignOrder>
                    <PageItem id="file">
                      {(words) => (
                        <div className="flex flex-col gap-1.5">
                          <Label htmlFor="import-file">{words(t('imports.wizard.file'))}</Label>
                          <Input
                            id="import-file"
                            type="file"
                            accept={IMPORT_ACCEPT}
                            aria-invalid={fileError ? true : undefined}
                            aria-describedby={fileError ? 'import-file-error' : undefined}
                            onChange={(e) => {
                              setFile(e.target.files?.[0] ?? null)
                              setFileError(null)
                              upload.reset()
                            }}
                          />
                          {fileError && <p id="import-file-error" className="text-sm text-destructive">{fileError}</p>}
                        </div>
                      )}
                    </PageItem>
                    {HAS_UPDATE_OPTION.includes(selected.type) && (
                      <PageItem id="update_existing">
                        {(words, help) => (
                          <div className="flex items-start gap-2">
                            <Switch id="update-existing" checked={updateExisting} onCheckedChange={setUpdateExisting} />
                            <div className="flex flex-col">
                              <Label htmlFor="update-existing" className="font-normal">{words(t('imports.wizard.updateExisting'))}</Label>
                              <span className="text-xs text-muted-foreground">{help(t('imports.wizard.updateExistingHint'))}</span>
                            </div>
                          </div>
                        )}
                      </PageItem>
                    )}
                  </InDesignOrder>
                  {uploadError?.code === 'IMPORT_BAD_HEADERS' && <HeaderProblems error={uploadError} />}
                  {upload.error && !(uploadError && ['IMPORT_BAD_HEADERS', 'VALIDATION_FAILED'].includes(uploadError.code)) && (
                    <p role="alert" className="text-sm text-destructive">{errorMessage(upload.error)}</p>
                  )}
                  <div>
                    <PageItem id="submit">
                      {(words) => (
                        <Button type="submit" disabled={upload.isPending}>
                          {upload.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <UploadIcon data-icon="inline-start" />}
                          {words(t('imports.wizard.upload'))}
                        </Button>
                      )}
                    </PageItem>
                  </div>
                </form>
              </CardContent>
            </Card>
          </PagePart>
        </>
      )}
    </div>
  )
}

// ——— One import ———

function Stat({ label, value, tone }: { label: string; value: number | null; tone?: 'error' }) {
  return (
    <div className="flex flex-col rounded-md border p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn('font-mono text-xl font-semibold', tone === 'error' && value ? 'text-destructive' : undefined)}>{n(value)}</dd>
    </div>
  )
}

function ErrorsTable({ record }: { record: ImportRecord }) {
  const t = useT()
  const errors = record.errors ?? []
  if (errors.length === 0) return null
  return (
    <Card>
      <CardHeader>
        <PageItem id="heading">{(words) => <CardTitle>{words(t('imports.errors.title'))}</CardTitle>}</PageItem>
        <PageItem id="intro" stays={record.errors_truncated}>
          <CardDescription>
            {record.errors_truncated ? t('imports.errors.first', { count: errors.length }) : t('imports.errors.fix')} {t('imports.errors.csv')}
          </CardDescription>
        </PageItem>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <PageItem id="download">
          {(words) => (
            <div>
              <Button variant="outline" size="sm" onClick={() => download(() => downloadErrors(record.id))}><DownloadIcon data-icon="inline-start" /> {words(t('imports.errors.download'))}</Button>
            </div>
          )}
        </PageItem>
        <div className="max-h-[28rem] overflow-auto rounded-md border">
          <Table aria-label={t('imports.errors.table')}>
            <TableHeader>
              <TableRow>
                <TableHead column="row" className="w-16 text-right">{t('imports.errors.row')}</TableHead>
                <TableHead column="column">{t('imports.errors.column')}</TableHead>
                <TableHead column="problem" className="min-w-[12rem]">{t('imports.errors.problem')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {errors.map((e, i) => (
                <TableRow key={i}>
                  <TableCell column="row" className="text-right font-mono">{e.row}</TableCell>
                  <TableCell column="column" className="font-mono text-xs">{e.column ?? '—'}</TableCell>
                  <TableCell column="problem" className="text-sm whitespace-normal">{e.message}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  )
}

/** Lists the import changes once it has finished (products, stock, customers, suppliers). */
const AFFECTED_KEYS = ['products', 'inventory', 'customers', 'suppliers', 'variant-picker', 'catalog']

export function ImportPage() {
  const { importId } = useParams()
  const can = useCan()
  const i18n = useI18n()
  const { t } = i18n
  const queryClient = useQueryClient()
  const { data, error, isPending, refetch } = useImportQuery(importId)
  const run = useRunImportMutation()
  const cancel = useCancelImportMutation()
  const [confirm, setConfirm] = useState<'run' | 'cancel' | null>(null)
  const status = data?.status
  const back = useBackTo('/imports')

  useEffect(() => {
    if (status === 'completed') void queryClient.invalidateQueries({ predicate: (q) => AFFECTED_KEYS.includes(String(q.queryKey[0])) })
  }, [status, queryClient])

  if (isPending) return <PagePart id="status"><LoadingState rows={5} label={t('imports.one.loading')} /></PagePart>
  if (!data) return <PagePart id="status"><ErrorState error={error} onRetry={() => refetch()} /></PagePart>

  const label = typeLabel(i18n, data.type)
  const mayRun = can(IMPORT_TYPES[data.type]?.permission ?? '')
  const planned = (data.to_create ?? 0) + (data.to_update ?? 0) + (data.to_skip ?? 0) || data.rows_valid || 0
  const processed = (data.created ?? 0) + (data.updated ?? 0) + (data.skipped ?? 0) + (data.failed_rows ?? 0)
  const percent = planned > 0 ? Math.min(100, Math.round((processed / planned) * 100)) : 0
  const done = IMPORT_TYPES[data.type]?.done

  const act = (action: 'run' | 'cancel') =>
    (action === 'run' ? run : cancel).mutate(data.id, {
      onSuccess: () => {
        setConfirm(null)
        toast.success(action === 'run' ? t('imports.one.started') : t('imports.one.cancelled'))
      },
      onError: (e) => {
        setConfirm(null)
        toast.error(e instanceof ApiError && e.code === 'IMPORT_NOT_READY' ? t('imports.one.notReady') : errorMessage(e))
      },
    })

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <PagePart id="header">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <PageItem id="back"><Button asChild variant="ghost" size="icon" aria-label={t('imports.one.back')}><Link to={back}><ArrowLeftIcon /></Link></Button></PageItem>
            <div className="min-w-0">
              <h1 className="font-heading text-2xl font-semibold tracking-tight">{t('imports.one.heading', { type: label })}</h1>
              <PageItem id="file"><p className="truncate text-sm text-muted-foreground">{data.file_name} · {data.created_by?.name ?? '—'} · {formatWhen(data.created_at)}</p></PageItem>
            </div>
          </div>
          <PageItem id="status"><StatusBadge status={data.status} /></PageItem>
        </div>
      </PagePart>

      <PagePart id="status">
        {data.status === 'validating' && (
          <Card>
            <CardContent className="flex items-center gap-3 pt-6" role="status">
              <Loader2Icon className="size-5 animate-spin text-muted-foreground" aria-hidden />
              <div>
                <PageItem id="checking">{(words) => <p className="font-medium">{words(t('imports.one.checking'))}</p>}</PageItem>
                <PageItem id="intro"><p className="text-sm text-muted-foreground">{t('imports.one.checkingHint')}</p></PageItem>
              </div>
            </CardContent>
          </Card>
        )}

        {data.status === 'validated' && (
          <Card>
            <CardHeader>
              <PageItem id="ready">{(words) => <CardTitle>{words(t('imports.one.ready'))}</CardTitle>}</PageItem>
              <PageItem id="intro"><CardDescription>{t('imports.one.checked', { count: n(data.rows_total) })}</CardDescription></PageItem>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label={t('imports.one.checkResult')}>
                <PageItem id="new">{(words) => <Stat label={words(t('imports.one.new'))} value={data.to_create} />}</PageItem>
                <PageItem id="updated">{(words) => <Stat label={words(t('imports.one.updated'))} value={data.to_update} />}</PageItem>
                <PageItem id="skipped">{(words) => <Stat label={words(t('imports.one.skipped'))} value={data.to_skip} />}</PageItem>
                <PageItem id="with_errors">{(words) => <Stat label={words(t('imports.one.withErrors'))} value={data.rows_error} tone="error" />}</PageItem>
              </dl>
              {!data.rows_valid ? (
                <PageItem id="no_valid_rows">{(words) => <p role="alert" className="text-sm text-destructive">{words(t('imports.one.noValidRows'))}</p>}</PageItem>
              ) : data.rows_error ? (
                <PageItem id="some_errors">{(words) => <p className="text-sm text-muted-foreground">{words(t('imports.one.someErrors'))}</p>}</PageItem>
              ) : null}
              {mayRun && (
                <PageItems className="flex flex-wrap gap-2">
                  <PageItem id="run">
                    <Button disabled={!data.rows_valid || run.isPending} onClick={() => setConfirm('run')}>
                      <UploadIcon data-icon="inline-start" /> {t('imports.one.run', { count: n(data.rows_valid) })}
                    </Button>
                  </PageItem>
                  <PageItem id="upload_corrected">{(words) => <Button variant="outline" asChild><Link to={`/imports/new?type=${data.type}`}>{words(t('imports.one.uploadCorrected'))}</Link></Button>}</PageItem>
                  <PageItem id="cancel">{(words) => <Button variant="ghost" disabled={cancel.isPending} onClick={() => setConfirm('cancel')}>{words(t('imports.one.cancel'))}</Button>}</PageItem>
                </PageItems>
              )}
            </CardContent>
          </Card>
        )}

        {data.status === 'importing' && (
          <Card>
            <CardHeader>
              <PageItem id="importing">{(words) => <CardTitle>{words(t('imports.one.importing'))}</CardTitle>}</PageItem>
              <PageItem id="intro"><CardDescription>{t('imports.one.progress', { done: n(processed), planned: n(planned) })}</CardDescription></PageItem>
            </CardHeader>
            <CardContent>
              <div role="progressbar" aria-label={t('imports.one.progressLabel')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={t('imports.one.progressValue', { done: String(processed), planned: String(planned) })} className="h-2 overflow-hidden rounded-full bg-muted">
                <div className="h-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
              </div>
            </CardContent>
          </Card>
        )}

        {data.status === 'completed' && (
          <Card>
            <CardHeader>
              <PageItem id="finished">{(words) => <CardTitle>{words(t('imports.one.finished'))}</CardTitle>}</PageItem>
              <PageItem id="intro"><CardDescription>{formatWhen(data.finished_at)}</CardDescription></PageItem>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label={t('imports.one.result')}>
                <PageItem id="created">{(words) => <Stat label={words(t('imports.one.created'))} value={data.created} />}</PageItem>
                <PageItem id="updated">{(words) => <Stat label={words(t('imports.one.updated'))} value={data.updated} />}</PageItem>
                <PageItem id="skipped">{(words) => <Stat label={words(t('imports.one.skipped'))} value={data.skipped} />}</PageItem>
                <PageItem id="failed">{(words) => <Stat label={words(t('imports.one.failed'))} value={data.failed_rows} tone="error" />}</PageItem>
              </dl>
              {!!data.failed_rows && <PageItem id="failed_rows">{(words) => <p className="text-sm text-muted-foreground">{words(t('imports.one.failedRows'))}</p>}</PageItem>}
              <div className="flex flex-wrap gap-2">
                {done && <PageItem id="done"><Button asChild><Link to={done.to}>{enumLabel(t, 'imports.done', data.type, done.label)}</Link></Button></PageItem>}
                <PageItem id="another">{(words) => <Button asChild variant="outline"><Link to={`/imports/new?type=${data.type}`}>{words(t('imports.one.another'))}</Link></Button>}</PageItem>
              </div>
            </CardContent>
          </Card>
        )}

        {data.status === 'failed' && (
          <Card>
            <CardContent className="flex flex-col gap-3 pt-6">
              <p role="alert" className="text-sm"><span className="font-medium text-destructive">{t('imports.one.failedTitle')}</span> {data.message ?? t('imports.one.tryAgain')}</p>
              <PageItem id="retry">{(words) => <div><Button asChild variant="outline"><Link to={`/imports/new?type=${data.type}`}>{words(t('imports.one.retry'))}</Link></Button></div>}</PageItem>
            </CardContent>
          </Card>
        )}

        {data.status === 'cancelled' && (
          <Card>
            <CardContent className="flex flex-col gap-3 pt-6">
              {/* IE-04: closed by retention (the only cancel with a message): it was never run. */}
              <p className="text-sm">{data.message ? t('imports.one.expired') : t('imports.one.wasCancelled')}</p>
              <PageItem id="start_again">{(words) => <div><Button asChild variant="outline"><Link to={`/imports/new?type=${data.type}`}>{words(t('imports.one.startAgain'))}</Link></Button></div>}</PageItem>
            </CardContent>
          </Card>
        )}
      </PagePart>

      {data.status !== 'validating' && <PagePart id="errors"><ErrorsTable record={data} /></PagePart>}

      <ConfirmDialog
        open={confirm === 'run'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={t('imports.one.confirmTitle', { count: n(data.rows_valid) })}
        description={[
          t('imports.one.confirmCounts', { create: n(data.to_create), update: n(data.to_update) }),
          data.rows_error ? t('imports.one.confirmErrors', { count: n(data.rows_error) }) : null,
          data.type === 'opening_stock' ? t('imports.one.confirmStock') : null,
        ].filter(Boolean).join(' ')}
        confirmLabel={t('imports.one.confirm')}
        destructive={false}
        pending={run.isPending}
        onConfirm={() => act('run')}
      />
      <ConfirmDialog
        open={confirm === 'cancel'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={t('imports.one.cancelTitle')}
        description={t('imports.one.cancelDescription')}
        confirmLabel={t('imports.one.cancel')}
        pending={cancel.isPending}
        onConfirm={() => act('cancel')}
      />
    </div>
  )
}
