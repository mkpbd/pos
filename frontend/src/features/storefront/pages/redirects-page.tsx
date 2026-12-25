import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { ArrowRightIcon, DownloadIcon, Loader2Icon, PencilIcon, PlusIcon, SearchCheckIcon, SignpostIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageItem, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/features/auth/use-auth'
import { StorefrontHeader } from '@/features/storefront/components/storefront-header'
import {
  downloadRedirectsCsv,
  fromPathProblem,
  isFullUrl,
  normalizePath,
  REDIRECT_LIMITS,
  SOURCE_LABEL,
  testRedirectPath,
  toPathProblem,
  TYPE_HINT,
  TYPE_LABEL,
  useDeleteRedirectMutation,
  useRedirectsQuery,
  useSaveRedirectMutation,
  type RedirectSource,
  type RedirectTestResult,
  type RedirectType,
  type StoreRedirect,
} from '@/features/storefront/redirects'
import { formatDateTime } from '@/features/web-orders/orders'
import { ApiError } from '@/lib/api/client'
import { fieldErrorMap } from '@/lib/forms'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

/*
 * Online store → Redirects (B16 §5): old addresses that send shoppers (and search engines) on to a
 * new one. Automatic ones come from address changes of pages, posts, products, categories and
 * brands; staff add, change and delete their own (and may change or delete automatic ones).
 * Search, a source filter, "Test a path" and a CSV download of the filtered list.
 */

const ALL = 'all'
const PER_PAGE = 25

type Editing = { kind: 'new' } | { kind: 'edit'; redirect: StoreRedirect } | null

const countFormat = new Intl.NumberFormat('en-US')

function RedirectDialog({ editing, onClose }: { editing: Exclude<Editing, null>; onClose: () => void }) {
  const t = useT()
  const save = useSaveRedirectMutation()
  const current = editing.kind === 'edit' ? editing.redirect : null
  const [from, setFrom] = useState(current?.from_path ?? '')
  const [to, setTo] = useState(current?.to_path ?? '')
  const [type, setType] = useState<RedirectType>(current?.type ?? 301)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const typeName = useId()
  const fromPreview = normalizePath(from)
  const showPreview = from.trim() !== '' && fromPreview !== from.trim() && !fromPathProblem(from)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (save.isPending) return
    const client: Record<string, string> = {}
    const fromProblem = fromPathProblem(from)
    const toProblem = toPathProblem(to, from)
    if (fromProblem) client.from_path = fromProblem
    if (toProblem) client.to_path = toProblem
    setErrors(client)
    if (Object.keys(client).length > 0) return
    save.mutate(
      { id: current?.id, input: { from_path: normalizePath(from), to_path: isFullUrl(to) ? to.trim() : normalizePath(to), type } },
      {
        onSuccess: (saved) => {
          toast.success(current ? t('storeAdmin.redirects.saved') : t('storeAdmin.redirects.added', { from: saved.from_path, to: saved.to_path }))
          onClose()
        },
        onError: (error) => setErrors(fieldErrorMap(error)),
      },
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{current ? t('storeAdmin.redirects.editTitle') : t('storeAdmin.redirects.addTitle')}</DialogTitle>
          <DialogDescription>{t('storeAdmin.redirects.dialogDescription')}</DialogDescription>
        </DialogHeader>
        <form id="redirect-form" noValidate onSubmit={submit} className="flex min-w-0 flex-col gap-4">
          {current?.source === 'auto' && (
            <p className="rounded-md border border-info/40 bg-info/10 p-3 text-sm">{t('storeAdmin.redirects.autoNote')}</p>
          )}
          <FormField label={t('storeAdmin.redirects.old')} error={errors.from_path} hint={t('storeAdmin.redirects.oldHint')}>
            <Input
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              maxLength={REDIRECT_LIMITS.path + 200}
              placeholder="/p/eid-2025"
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              autoFocus
            />
          </FormField>
          {showPreview && (
            <p className="-mt-2 text-xs text-muted-foreground" data-testid="redirect-from-preview">
              {t('storeAdmin.redirects.savedAs')} <span className="font-mono text-foreground">{fromPreview}</span>
            </p>
          )}
          <FormField label={t('storeAdmin.redirects.new')} error={errors.to_path} hint={t('storeAdmin.redirects.newHint')}>
            <Input value={to} onChange={(e) => setTo(e.target.value)} maxLength={REDIRECT_LIMITS.path} placeholder="/p/eid-2026" autoCapitalize="none" autoComplete="off" spellCheck={false} />
          </FormField>
          {isFullUrl(to) && !toPathProblem(to, from) && (
            <p role="note" data-testid="redirect-external-warning" className="-mt-2 rounded-md border border-warning/50 bg-warning/10 p-3 text-sm">
              {t('storeAdmin.redirects.external')}
            </p>
          )}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">{t('storeAdmin.redirects.kind')}</legend>
            {([301, 302] as const).map((value) => (
              <label key={value} className="flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50">
                <input
                  type="radio"
                  name={typeName}
                  value={value}
                  checked={type === value}
                  onChange={() => setType(value)}
                  aria-labelledby={`${typeName}-${value}`}
                  aria-describedby={`${typeName}-${value}-hint`}
                  className="mt-0.5 size-4 accent-primary"
                />
                <span className="flex flex-col gap-0.5">
                  <span id={`${typeName}-${value}`} className="font-medium">
                    {TYPE_LABEL[value]}
                  </span>
                  <span id={`${typeName}-${value}-hint`} className="text-muted-foreground">
                    {TYPE_HINT[value]}
                  </span>
                </span>
              </label>
            ))}
            {errors.type && <p className="text-sm text-destructive">{errors.type}</p>}
          </fieldset>
          {errors.form && (
            <p role="alert" className="text-sm text-destructive">
              {errors.form}
            </p>
          )}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="redirect-form" disabled={save.isPending}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {current ? t('storeAdmin.redirects.save') : t('storeAdmin.redirects.add')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type TestState = { status: 'idle' } | { status: 'busy' } | { status: 'done'; result: RedirectTestResult } | { status: 'error'; message: string }

/** "Test a path": which redirect an address follows, in words. */
function TestPath() {
  const t = useT()
  const [value, setValue] = useState('')
  const [state, setState] = useState<TestState>({ status: 'idle' })
  const [problem, setProblem] = useState<string | null>(null)
  const controller = useRef<AbortController | null>(null)
  const inputId = useId()
  const problemId = useId()

  useEffect(() => () => controller.current?.abort(), [])

  const run = async (event: FormEvent) => {
    event.preventDefault()
    const path = normalizePath(value)
    if (path === '' || /\s/.test(value.trim())) {
      setProblem(path === '' ? t('storeAdmin.redirects.testEmpty') : t('storeAdmin.redirect.check.spaces'))
      return
    }
    setProblem(null)
    controller.current?.abort()
    const abort = new AbortController()
    controller.current = abort
    setState({ status: 'busy' })
    try {
      const result = await testRedirectPath(path, abort.signal)
      if (!abort.signal.aborted) setState({ status: 'done', result })
    } catch (error) {
      if (abort.signal.aborted) return
      setState({ status: 'error', message: error instanceof ApiError ? errorMessage(error) : t('storeAdmin.redirects.testFailed') })
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <SearchCheckIcon className="size-4" aria-hidden /> {t('storeAdmin.redirects.testTitle')}
        </CardTitle>
        <CardDescription>{t('storeAdmin.redirects.testDescription')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <form onSubmit={(e) => void run(e)} noValidate className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Label htmlFor={inputId}>{t('storeAdmin.redirects.testAddress')}</Label>
            <Input
              id={inputId}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="/p/eid-2025"
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={!!problem || undefined}
              aria-describedby={problem ? problemId : undefined}
            />
          </div>
          <Button type="submit" variant="outline" disabled={state.status === 'busy'}>
            {state.status === 'busy' && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('storeAdmin.redirects.test')}
          </Button>
        </form>
        {problem && (
          <p id={problemId} className="text-sm text-destructive">
            {problem}
          </p>
        )}
        <div role="status" aria-live="polite" data-testid="redirect-test-result" className="text-sm">
          {state.status === 'done' &&
            (state.result.redirect ? (
              <div className="flex flex-col gap-1 rounded-md border p-3">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-mono break-all">{state.result.path}</span>
                  <ArrowRightIcon className="size-4 shrink-0" aria-label={t('storeAdmin.redirects.goesTo')} />
                  <span className="font-mono break-all">{state.result.redirect.to_path}</span>
                </p>
                {state.result.live && <p className="text-muted-foreground">{t('storeAdmin.redirects.liveAgain')}</p>}
                <p className="text-muted-foreground">
                  {TYPE_LABEL[state.result.redirect.type]} · {SOURCE_LABEL[state.result.redirect.source]}
                  {state.result.final_path && state.result.final_path !== state.result.redirect.to_path ? t('storeAdmin.redirects.endsAt', { path: state.result.final_path }) : ''}
                </p>
              </div>
            ) : (
              <p className="rounded-md border p-3">
                {t('storeAdmin.redirects.noRedirect')} <span className="font-mono break-all">{state.result.path}</span>{' '}
                {state.result.live === true
                  ? t('storeAdmin.redirects.livePage')
                  : state.result.live === false
                    ? t('storeAdmin.redirects.notFound')
                    : t('storeAdmin.redirects.unknown')}
              </p>
            ))}
          {state.status === 'error' && <p className="text-destructive">{state.message}</p>}
        </div>
      </CardContent>
    </Card>
  )
}

/** Online store → Redirects (B16 §5). */
export function RedirectsPage() {
  const t = useT()
  const me = useAuth()
  const timeZone = me.organization?.timezone
  const [searchParams, setSearchParams] = useSearchParams()
  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  const [search, setSearch] = useState('')
  const [source, setSource] = useState<RedirectSource | typeof ALL>(ALL)
  const term = useDebouncedValue(search.trim())
  const filters = { ...(term ? { search: term } : {}), ...(source !== ALL ? { source } : {}) }
  const redirects = useRedirectsQuery({ page, per_page: PER_PAGE, ...filters })
  const remove = useDeleteRedirectMutation()
  const [editing, setEditing] = useState<Editing>(null)
  const [deleting, setDeleting] = useState<StoreRedirect | null>(null)
  const [downloading, setDownloading] = useState(false)
  const rows = redirects.data?.items ?? []
  const filtered = term !== '' || source !== ALL

  const setPage = (p: number) => {
    const next = new URLSearchParams(searchParams)
    if (p === 1) next.delete('page')
    else next.set('page', String(p))
    setSearchParams(next, { replace: true })
  }

  const download = async () => {
    setDownloading(true)
    try {
      const file = await downloadRedirectsCsv(filters)
      toast.success(t('common.export.downloaded', { file: file.filename }))
    } catch (error) {
      toast.error(error instanceof Error ? errorMessage(error) : t('storeAdmin.redirects.downloadFailed'))
    } finally {
      setDownloading(false)
    }
  }

  const addButton = (label = t('storeAdmin.redirects.add')) => (
    <Button onClick={() => setEditing({ kind: 'new' })}>
      <PlusIcon data-icon="inline-start" /> {label}
    </Button>
  )

  return (
    <div className="flex flex-col gap-6">
      <StorefrontHeader />
      <PagePart id="table">
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div className="flex max-w-3xl flex-col gap-1.5">
              <PageItem id="heading">{(words) => <CardTitle>{words(t('storeAdmin.redirects.title'))}</CardTitle>}</PageItem>
              <PageItem id="note">{(words) => <CardDescription>{words(t('storeAdmin.redirects.description'))}</CardDescription>}</PageItem>
            </div>
            <div className="flex flex-wrap gap-2">
              <PageItem id="download">
                {(words) => (
                  <Button variant="outline" onClick={() => void download()} disabled={downloading || redirects.isPending || rows.length === 0} aria-busy={downloading}>
                    {downloading ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <DownloadIcon data-icon="inline-start" />}
                    {downloading ? t('storeAdmin.redirects.downloading') : words(t('storeAdmin.redirects.download'))}
                  </Button>
                )}
              </PageItem>
              <PageItem id="create">{(words) => addButton(words(t('storeAdmin.redirects.add')))}</PageItem>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-col gap-2 sm:flex-row">
              <PageItem id="search">
                {(words) => (
                  <Input
                    type="search"
                    aria-label={words(t('storeAdmin.redirects.search'))}
                    placeholder={words(t('storeAdmin.redirects.searchPlaceholder'))}
                    className="w-full sm:max-w-xs"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value)
                      if (page !== 1) setPage(1)
                    }}
                  />
                )}
              </PageItem>
              <PageItem id="show">
                <Select
                  value={source}
                  onValueChange={(value) => {
                    setSource(value as RedirectSource | typeof ALL)
                    if (page !== 1) setPage(1)
                  }}
                >
                  <SelectTrigger aria-label={t('storeAdmin.redirects.show')} className="w-full sm:w-52">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>{t('storeAdmin.redirects.all')}</SelectItem>
                    <SelectItem value="auto">{t('storeAdmin.redirects.autoOnly')}</SelectItem>
                    <SelectItem value="manual">{t('storeAdmin.redirects.manualOnly')}</SelectItem>
                  </SelectContent>
                </Select>
              </PageItem>
            </div>

            {redirects.isPending ? (
              <LoadingState rows={4} label={t('storeAdmin.redirects.loading')} />
            ) : redirects.error ? (
              <ErrorState error={redirects.error} onRetry={() => void redirects.refetch()} />
            ) : rows.length === 0 ? (
              <EmptyState
                title={filtered ? t('storeAdmin.redirects.noMatch') : t('storeAdmin.redirects.empty')}
                description={filtered ? t('storeAdmin.redirects.noMatchHint') : t('storeAdmin.redirects.emptyHint')}
                action={filtered ? undefined : addButton()}
              />
            ) : (
              <>
                <div className="overflow-x-auto rounded-md border">
                  <Table aria-label={t('storeAdmin.redirects.title')}>
                    <TableHeader>
                      <TableRow>
                        <TableHead column="old">{t('storeAdmin.redirects.old')}</TableHead>
                        <TableHead column="new">{t('storeAdmin.redirects.new')}</TableHead>
                        <TableHead column="kind" className="hidden lg:table-cell">{t('storeAdmin.redirects.kind')}</TableHead>
                        <TableHead column="added" className="hidden md:table-cell">{t('storeAdmin.redirects.colAdded')}</TableHead>
                        <TableHead column="used" className="text-right">{t('storeAdmin.redirects.colUsed')}</TableHead>
                        <TableHead column="actions" className="w-0">
                          <span className="sr-only">{t('storeAdmin.domains.actions')}</span>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((r) => (
                        <TableRow key={r.id} data-testid={`redirect-${r.id}`}>
                          <TableCell column="old" className="max-w-64">
                            <span className="font-mono text-sm break-all">{r.from_path}</span>
                            <span className="mt-1 block text-xs text-muted-foreground md:hidden">{SOURCE_LABEL[r.source]}</span>
                          </TableCell>
                          <TableCell column="new" className="max-w-64 font-mono text-sm break-all">{r.to_path}</TableCell>
                          <TableCell column="kind" className="hidden text-sm whitespace-nowrap lg:table-cell">{TYPE_LABEL[r.type]}</TableCell>
                          <TableCell column="added" className="hidden md:table-cell">
                            <Badge variant={r.source === 'auto' ? 'info' : 'outline'}>{SOURCE_LABEL[r.source]}</Badge>
                          </TableCell>
                          <TableCell column="used" className="text-right">
                            <span className="font-mono tabular-nums">{countFormat.format(r.hits)}</span>
                            <span className="sr-only"> {t('storeAdmin.redirects.times', { count: r.hits })}</span>
                            <div className="text-xs whitespace-nowrap text-muted-foreground">{r.last_hit_at ? t('storeAdmin.redirects.lastUsed', { date: formatDateTime(r.last_hit_at, timeZone) }) : t('storeAdmin.redirects.notUsed')}</div>
                          </TableCell>
                          <TableCell column="actions">
                            <div className="flex justify-end gap-1">
                              <Button variant="ghost" size="icon-sm" aria-label={t('storeAdmin.redirects.editLabel', { path: r.from_path })} onClick={() => setEditing({ kind: 'edit', redirect: r })}>
                                <PencilIcon />
                              </Button>
                              <Button variant="ghost" size="icon-sm" aria-label={t('storeAdmin.redirects.deleteLabel', { path: r.from_path })} onClick={() => setDeleting(r)}>
                                <Trash2Icon />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <PaginationBar pagination={redirects.data.pagination} onPageChange={setPage} />
              </>
            )}
          </CardContent>
        </Card>
      </PagePart>

      <PagePart id="test"><TestPath /></PagePart>

      <PagePart id="note">
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <SignpostIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t('storeAdmin.redirects.chains')}
        </p>
      </PagePart>

      {editing && <RedirectDialog key={editing.kind === 'edit' ? editing.redirect.id : 'new'} editing={editing} onClose={() => setEditing(null)} />}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('storeAdmin.redirects.deleteTitle', { path: deleting?.from_path ?? '' })}
        description={t('storeAdmin.redirects.deleteDescription')}
        confirmLabel={t('storeAdmin.action.deleteShort')}
        pending={remove.isPending}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => {
              toast.success(t('storeAdmin.redirects.deleted'))
              setDeleting(null)
            },
            onError: (e) => toast.error(errorMessage(e)),
          })
        }
      />
    </div>
  )
}
