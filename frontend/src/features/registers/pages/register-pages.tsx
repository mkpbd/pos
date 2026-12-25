import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArrowDownToLineIcon, ArrowLeftIcon, ArrowUpFromLineIcon, LockIcon, VaultIcon, PencilIcon, PlayIcon, PlusIcon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { REGISTER_TABS } from '@/features/inventory/sections'
import { CashMovementDialog, CloseSessionDialog, OpenSessionDialog } from '@/features/registers/components/session-dialogs'
import { SessionReportView } from '@/features/registers/components/session-report'
import {
  useCashRegistersQuery,
  useCurrentSessionQuery,
  useRegisterSessionsQuery,
  useSaveCashRegisterMutation,
  useSessionReportQuery,
  varianceTone,
  type CashRegister,
  type SessionStatus,
} from '@/features/registers/api'
import type { PaymentDirection } from '@/features/payments/api'
import { fieldErrorMap } from '@/lib/forms'
import { pageFrom, useBackTo, useListState, useUrlFilters } from '@/lib/use-url-filters'
import { useSessionStore } from '@/stores/session-store'
import { useI18n } from '@/i18n/use-i18n'

/** Mounted inside DialogContent, so each opening starts from the register's current values. */
function RegisterForm({ register, onOpenChange, save }: { register: CashRegister | null; onOpenChange: (open: boolean) => void; save: ReturnType<typeof useSaveCashRegisterMutation> }) {
  const me = useAuth()
  const { t } = useI18n()
  const activeBranchId = useSessionStore((s) => s.activeBranchId)
  const [branchId, setBranchId] = useState(register?.branch?.id ?? activeBranchId ?? '')
  const [code, setCode] = useState(register?.code ?? '')
  const [name, setName] = useState(register?.name ?? '')
  const [active, setActive] = useState(register?.is_active ?? true)
  // REG1: close controls.
  const [blind, setBlind] = useState(register?.blind_close ?? false)
  const [varianceLimit, setVarianceLimit] = useState(register?.variance_limit ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const input = { ...(register ? {} : { branch_id: branchId }), code: code.trim(), name: name.trim(), is_active: active, blind_close: blind, variance_limit: varianceLimit.trim() || null }
    save.mutate({ id: register?.id, input }, {
      onSuccess: (r) => { toast.success(t('registers.form.saved', { name: r.name })); onOpenChange(false) },
      onError: (err) => setErrors(fieldErrorMap(err)),
    })
  }

  return (
    <>
      <DialogHeader><DialogTitle>{register ? t('registers.form.edit', { name: register.name }) : t('registers.form.new')}</DialogTitle></DialogHeader>
      <form id="register-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {!register && (
          <FormField label={t('registers.form.branch')} error={errors.branch_id} className="sm:col-span-2">
            <Select value={branchId} onValueChange={setBranchId}>
              <SelectTrigger className="w-full" aria-label={t('registers.form.branch')}><SelectValue placeholder={t('registers.form.chooseBranch')} /></SelectTrigger>
              <SelectContent>{me.branches.filter((b) => b.is_active).map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}</SelectContent>
            </Select>
          </FormField>
        )}
        <FormField label={t('registers.form.code')} error={errors.code}>
          <Input maxLength={30} className="font-mono uppercase" value={code} onChange={(e) => setCode(e.target.value)} placeholder="REG-02" />
        </FormField>
        <FormField label={t('registers.form.name')} error={errors.name}>
          <Input maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="Counter 2" />
        </FormField>
        <div className="flex items-center gap-2 sm:col-span-2">
          <Switch id="register-active" checked={active} onCheckedChange={setActive} />
          <Label htmlFor="register-active" className="font-normal">{t('registers.form.active')}</Label>
        </div>
        <div className="flex items-center gap-2 sm:col-span-2">
          <Switch id="register-blind" checked={blind} onCheckedChange={setBlind} />
          <Label htmlFor="register-blind" className="font-normal">{t('registers.form.blindClose')}</Label>
        </div>
        <FormField label={t('registers.form.varianceLimit')} hint={t('registers.form.varianceLimitHint')} error={errors.variance_limit} className="sm:col-span-2">
          <Input inputMode="decimal" className="font-mono" value={varianceLimit} onChange={(e) => setVarianceLimit(e.target.value)} placeholder="50" />
        </FormField>
        {errors.form && <p role="alert" className="text-sm text-destructive sm:col-span-2">{errors.form}</p>}
      </form>
      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>{t('common.cancel')}</Button>
        <Button type="submit" form="register-form" disabled={save.isPending || (!register && !branchId)}>{t('common.save')}</Button>
      </DialogFooter>
    </>
  )
}

function RegisterDialog({ register, onOpenChange }: { register: CashRegister | null | undefined; onOpenChange: (open: boolean) => void }) {
  const save = useSaveCashRegisterMutation()
  return (
    <Dialog open={register !== undefined} onOpenChange={(o) => { if (!save.isPending) onOpenChange(o) }}>
      <DialogContent>
        {register !== undefined && <RegisterForm register={register} onOpenChange={onOpenChange} save={save} />}
      </DialogContent>
    </Dialog>
  )
}

/** The caller's own open shift, with shortcuts to its report. */
function MySessionCard() {
  const { t, money, time } = useI18n()
  const current = useCurrentSessionQuery()
  const session = current.data
  if (current.isPending || current.error || !session) return null

  return (
    <Card size="sm">
      <CardContent className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs text-muted-foreground">{t('registers.mine.title')}</div>
          <div className="font-medium">
            <span className="font-mono">{session.number}</span> · {session.register?.name} · {t('registers.mine.since', { time: time(session.opened_at) })}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-muted-foreground">{t('registers.mine.expected')} <span className="font-mono font-semibold text-foreground">{money(session.cash.expected, session.currency)}</span></span>
          <Button asChild size="sm"><Link to={`/cash-registers/sessions/${session.id}`}>{t('registers.mine.openReport')}</Link></Button>
        </div>
      </CardContent>
    </Card>
  )
}

export function CashRegistersPage() {
  const can = useCan()
  const { t } = useI18n()
  const navigate = useNavigate()
  const branchId = useSessionStore((s) => s.activeBranchId) ?? undefined
  const canOperate = can('cash_registers.operate')
  const canManage = can('cash_registers.manage')
  const { data, error, isPending, refetch } = useCashRegistersQuery({})
  const current = useCurrentSessionQuery(canOperate)
  const [editing, setEditing] = useState<CashRegister | null | undefined>(undefined)
  const [opening, setOpening] = useState<CashRegister | null>(null)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('registers.page.title')}
        description={t('registers.page.description')}
        actions={canManage && <PageItem id="create">{(words) => <Button onClick={() => setEditing(null)}><PlusIcon data-icon="inline-start" /> {words(t('registers.page.new'))}</Button>}</PageItem>}
      />
      <SectionTabs tabs={REGISTER_TABS} label={t('registers.page.tabs')} />
      <PagePart id="my_session">{canOperate && <MySessionCard />}</PagePart>

      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={3} label={t('registers.page.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.length === 0 ? (
          <EmptyState title={t('registers.page.empty')} description={canManage ? t('registers.page.emptyManage') : t('registers.page.emptyView')} />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead column="register">{t('registers.register')}</TableHead>
                  <TableHead column="branch">{t('registers.page.branch')}</TableHead>
                  <TableHead column="session">{t('registers.page.session')}</TableHead>
                  <TableHead column="actions"><span className="sr-only">{t('registers.page.actions')}</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell column="register">
                      <div className="font-medium">{r.name}</div>
                      <div className="font-mono text-xs text-muted-foreground">{r.code}</div>
                    </TableCell>
                    <TableCell column="branch" className="text-sm">{r.branch?.name ?? '—'}</TableCell>
                    <TableCell column="session" className="text-sm">
                      {!r.is_active ? (
                        <Badge variant="outline">{t('registers.page.inactive')}</Badge>
                      ) : r.open_session ? (
                        <span className="flex flex-wrap items-center gap-2">
                          <Badge variant="success">{t('registers.page.open')}</Badge>
                          <span className="font-mono text-xs">{r.open_session.number}</span>
                          <span className="text-muted-foreground">{r.open_session.opened_by.name}</span>
                        </span>
                      ) : (
                        <Badge variant="secondary">{t('registers.page.free')}</Badge>
                      )}
                    </TableCell>
                    <TableCell column="actions" className="text-right whitespace-nowrap">
                      {r.open_session && (can('cash_registers.view') || current.data?.id === r.open_session.id) && (
                        <Button variant="ghost" size="sm" onClick={() => navigate(`/cash-registers/sessions/${r.open_session?.id}`)}>{t('registers.page.report')}</Button>
                      )}
                      {canOperate && r.is_active && !r.open_session && !current.data && r.branch?.id === branchId && (
                        <Button variant="outline" size="sm" onClick={() => setOpening(r)}><PlayIcon data-icon="inline-start" /> {t('registers.open.submit')}</Button>
                      )}
                      {canManage && <Button variant="ghost" size="icon-sm" aria-label={t('registers.page.edit', { name: r.name })} onClick={() => setEditing(r)}><PencilIcon /></Button>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </PagePart>

      {canManage && <RegisterDialog register={editing} onOpenChange={(o) => !o && setEditing(undefined)} />}
      <OpenSessionDialog
        open={opening !== null}
        onOpenChange={(o) => !o && setOpening(null)}
        branchId={opening?.branch?.id}
        registerId={opening?.id}
        onOpened={(report) => navigate(`/cash-registers/sessions/${report.id}`)}
      />
    </div>
  )
}

export function RegisterSessionsPage() {
  const { t, money, dateTime } = useI18n()
  // PS-02: status and page live in the URL, so Back from a session keeps them.
  const [params, setFilters] = useUrlFilters({ status: 'all', page: '1' })
  const status = params.status as SessionStatus | 'all'
  const page = pageFrom(params.page)
  const setPage = (next: number) => setFilters({ page: String(next) })
  const listState = useListState()
  const filters = { status: status === 'all' ? undefined : status }
  const { data, error, isPending, refetch } = useRegisterSessionsQuery({ page, ...filters })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('registers.page.title')}
        description={t('registers.sessions.description')}
        actions={<PageItem id="export"><ExportMenu list="registerSessions" query={filters} disabled={!data?.items.length} /></PageItem>}
      />
      <SectionTabs tabs={REGISTER_TABS} label={t('registers.page.tabs')} />
      <PagePart id="filters">
        <PageItem id="status">
          <Select value={status} onValueChange={(v) => setFilters({ status: v, page: '1' })}>
            <SelectTrigger className="w-40" aria-label={t('registers.sessions.filter')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('registers.sessions.all')}</SelectItem>
              <SelectItem value="open">{t('registers.page.open')}</SelectItem>
              <SelectItem value="closed">{t('registers.sessions.closed')}</SelectItem>
            </SelectContent>
          </Select>
        </PageItem>
      </PagePart>

      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={5} label={t('registers.sessions.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState title={t('registers.sessions.empty')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead column="session">{t('registers.page.session')}</TableHead>
                    <TableHead column="register" className="hidden md:table-cell">{t('registers.register')}</TableHead>
                    <TableHead column="opened">{t('registers.report.opened')}</TableHead>
                    <TableHead column="float" className="text-right">{t('registers.sessions.float')}</TableHead>
                    <TableHead column="expected" className="hidden text-right sm:table-cell">{t('registers.report.expected')}</TableHead>
                    <TableHead column="counted" className="hidden text-right sm:table-cell">{t('registers.report.counted')}</TableHead>
                    <TableHead column="variance" className="text-right">{t('registers.report.variance')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((s) => {
                    const tone = varianceTone(s.variance)
                    return (
                      <TableRow key={s.id}>
                        <TableCell column="session">
                          <Link to={`/cash-registers/sessions/${s.id}`} state={listState} className="font-mono text-sm underline-offset-4 hover:underline">{s.number}</Link>
                          {s.status === 'open' && <Badge variant="success" className="ml-2">{t('registers.page.open')}</Badge>}
                        </TableCell>
                        <TableCell column="register" className="hidden text-sm md:table-cell">{s.register?.name} · {s.branch?.name}</TableCell>
                        <TableCell column="opened" className="text-sm">{dateTime(s.opened_at)}<div className="text-xs text-muted-foreground">{s.opened_by.name}</div></TableCell>
                        <TableCell column="float" className="text-right font-mono">{money(s.opening_float)}</TableCell>
                        <TableCell column="expected" className="hidden text-right font-mono sm:table-cell">{money(s.expected_cash)}</TableCell>
                        <TableCell column="counted" className="hidden text-right font-mono sm:table-cell">{money(s.counted_cash)}</TableCell>
                        <TableCell column="variance" className="text-right">
                          {tone ? <span className="flex items-center justify-end gap-2 font-mono">{money(s.variance)} <Badge variant={tone.variant}>{tone.label}</Badge></span> : '—'}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={setPage} /></PagePart>
          </>
        )}
      </PagePart>
    </div>
  )
}

export function RegisterSessionPage() {
  const { sessionId } = useParams()
  const can = useCan()
  const { t } = useI18n()
  const { data: report, error, isPending, refetch } = useSessionReportQuery(sessionId)
  const current = useCurrentSessionQuery(can('cash_registers.operate'))
  const backTo = useBackTo('/cash-registers/sessions')
  const [moving, setMoving] = useState<{ direction: PaymentDirection; kind?: 'safe_drop' } | null>(null)
  const [closing, setClosing] = useState(false)

  if (isPending) return <LoadingState rows={6} label={t('registers.session.loading')} />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />

  const mine = current.data?.id === report.id
  const open = report.status === 'open'

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="icon" aria-label={t('registers.session.back')}><Link to={backTo}><ArrowLeftIcon /></Link></Button>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">{report.number}</h1>
          {open ? <Badge variant="success">{t('registers.page.open')}</Badge> : <Badge variant="secondary">{t('registers.sessions.closed')}</Badge>}
        </div>
        {open && (
          <div className="flex flex-wrap gap-2">
            {mine && (
              <>
                <Button variant="outline" onClick={() => setMoving({ direction: 'in' })}><ArrowDownToLineIcon data-icon="inline-start" /> {t('registers.cashIn')}</Button>
                <Button variant="outline" onClick={() => setMoving({ direction: 'out' })}><ArrowUpFromLineIcon data-icon="inline-start" /> {t('registers.cashOut')}</Button>
                {/* REG1: cash dropped into the safe mid-shift. */}
                <Button variant="outline" onClick={() => setMoving({ direction: 'out', kind: 'safe_drop' })}><VaultIcon data-icon="inline-start" /> {t('registers.safeDrop')}</Button>
              </>
            )}
            {(mine || can('cash_registers.manage')) && <Button onClick={() => setClosing(true)}><LockIcon data-icon="inline-start" /> {t('registers.close.submit')}</Button>}
          </div>
        )}
      </div>

      <SessionReportView report={report} />

      {mine && moving && <CashMovementDialog open onOpenChange={(o) => !o && setMoving(null)} session={report} direction={moving.direction} kind={moving.kind} />}
      <CloseSessionDialog open={closing} onOpenChange={setClosing} session={report} />
    </div>
  )
}
