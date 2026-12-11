import { useRef, useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useBranchesQuery } from '@/features/branches/api'
import { ManagerApprovalDialog } from '@/features/pos/components/manager-approval'
import { isRetryable } from '@/features/returns/api'
import {
  useCashMovementMutation,
  useCashRegistersQuery,
  useCloseSessionMutation,
  useOpenSessionMutation,
  varianceTone,
  type Denomination,
  type RegisterSession,
  type SessionReport,
} from '@/features/registers/api'
import type { PaymentDirection } from '@/features/payments/api'
import { isZeroDecimal, MONEY_PATTERN, subtractDecimal } from '@/lib/money'
import { ApiError } from '@/lib/api/client'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'

// Each dialog's form lives in a component inside DialogContent, which unmounts when the
// dialog closes — so every opening starts with a fresh form.

const validMoney = (v: string) => MONEY_PATTERN.test(v.trim())

type OpenProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  branchId: string | undefined
  /** Preselects (and locks) a register, e.g. when opened from the registers list. */
  registerId?: string
  onOpened?: (report: SessionReport) => void
}

function OpenSessionForm({ onOpenChange, branchId, registerId, onOpened, openSession }: Omit<OpenProps, 'open'> & { openSession: ReturnType<typeof useOpenSessionMutation> }) {
  const { t } = useI18n()
  const registers = useCashRegistersQuery({ branch_id: branchId }, { enabled: !!branchId })
  const free = (registers.data ?? []).filter((r) => r.is_active && (r.open_session === null || r.id === registerId))
  const [selected, setSelected] = useState(registerId ?? '')
  const [float, setFloat] = useState('')
  const [error, setError] = useState<string | null>(null)

  // A single free register needs no choice.
  const chosen = selected || (free.length === 1 ? free[0]?.id : undefined) || ''

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!chosen) return setError(t('registers.open.chooseRegister'))
    if (!validMoney(float)) return setError(t('registers.open.countFloat'))
    setError(null)
    openSession.mutate({ registerId: chosen, openingFloat: float.trim() }, {
      onSuccess: (report) => {
        toast.success(t('registers.open.opened', { number: report.number, register: report.register?.name ?? t('registers.open.theRegister') }))
        onOpenChange(false)
        onOpened?.(report)
      },
      onError: (err) => setError(errorMessage(err)),
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('registers.open.title')}</DialogTitle>
        <DialogDescription>{t('registers.open.description')}</DialogDescription>
      </DialogHeader>
      <form id="open-session-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <FormField label={t('registers.register')}>
          <Select value={chosen} onValueChange={setSelected} disabled={!!registerId || registers.isPending}>
            <SelectTrigger className="w-full" aria-label={t('registers.register')}>
              <SelectValue placeholder={registers.isPending ? t('registers.loadingRegisters') : free.length === 0 ? t('registers.noFree') : t('registers.choose')} />
            </SelectTrigger>
            <SelectContent>
              {free.map((r) => <SelectItem key={r.id} value={r.id}>{r.name} ({r.code})</SelectItem>)}
            </SelectContent>
          </Select>
        </FormField>
        <FormField label={t('registers.open.float')}>
          <Input inputMode="decimal" className="font-mono" autoFocus value={float} onChange={(e) => setFloat(e.target.value)} placeholder="0.00" />
        </FormField>
        {!registers.isPending && free.length === 0 && (
          <p className="text-sm text-muted-foreground">{t('registers.open.allInUse')}</p>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </form>
      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)} disabled={openSession.isPending}>{t('common.cancel')}</Button>
        <Button type="submit" form="open-session-form" disabled={openSession.isPending || free.length === 0}>
          {openSession.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {t('registers.open.submit')}
        </Button>
      </DialogFooter>
    </>
  )
}

/** Opens a shift on one of the branch's free, active registers with a counted opening float. */
export function OpenSessionDialog({ open, onOpenChange, ...rest }: OpenProps) {
  const openSession = useOpenSessionMutation()
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!openSession.isPending) onOpenChange(o) }}>
      <DialogContent>
        <OpenSessionForm onOpenChange={onOpenChange} openSession={openSession} {...rest} />
      </DialogContent>
    </Dialog>
  )
}

/** REG1: `kind: 'safe_drop'` is a cash out dropped into the safe mid-shift. */
type MovementProps = { onOpenChange: (open: boolean) => void; session: SessionReport; direction: PaymentDirection; kind?: 'safe_drop' }

function CashMovementForm({ onOpenChange, session, direction, kind, move }: MovementProps & { move: ReturnType<typeof useCashMovementMutation> }) {
  const { t, money } = useI18n()
  const drop = kind === 'safe_drop'
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  // One Idempotency-Key per logical movement, kept while the same movement is retried.
  const pending = useRef<{ fingerprint: string; key: string } | null>(null)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!validMoney(amount) || isZeroDecimal(amount)) return setError(t('registers.move.amountInvalid'))
    if (!reason.trim()) return setError(t('registers.move.reasonRequired'))
    setError(null)
    const input = { direction, amount: amount.trim(), reason: reason.trim(), ...(drop ? { kind } : {}) }
    const fingerprint = JSON.stringify(input)
    if (pending.current?.fingerprint !== fingerprint) pending.current = { fingerprint, key: crypto.randomUUID() }

    move.mutate({ sessionId: session.id, input, idempotencyKey: pending.current.key }, {
      onSuccess: () => {
        pending.current = null
        toast.success(t(drop ? 'registers.move.recordedSafeDrop' : direction === 'in' ? 'registers.move.recordedIn' : 'registers.move.recordedOut', { amount: money(input.amount, session.currency) }))
        onOpenChange(false)
      },
      onError: (err) => {
        if (!isRetryable(err)) pending.current = null
        setError(isRetryable(err) ? t('registers.move.retry', { message: errorMessage(err) }) : errorMessage(err))
      },
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{drop ? t('registers.safeDrop') : direction === 'in' ? t('registers.cashIn') : t('registers.cashOut')}</DialogTitle>
        <DialogDescription>
          {session.blind ? t('registers.close.blind') : <>{t('registers.move.expectedNow', { number: session.number })} <span className="font-mono">{money(session.cash.expected, session.currency)}</span></>}
        </DialogDescription>
      </DialogHeader>
      <form id="cash-movement-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <FormField label={t('registers.amount')}>
          <Input inputMode="decimal" className="font-mono" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} />
        </FormField>
        <FormField label={t('registers.reason')}>
          <Input maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={drop ? t('registers.move.safeDropPlaceholder') : direction === 'in' ? t('registers.move.placeholderIn') : t('registers.move.placeholderOut')} />
        </FormField>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </form>
      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)} disabled={move.isPending}>{t('common.cancel')}</Button>
        <Button type="submit" form="cash-movement-form" disabled={move.isPending}>
          {move.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {drop ? t('registers.move.recordSafeDrop') : direction === 'in' ? t('registers.move.recordIn') : t('registers.move.recordOut')}
        </Button>
      </DialogFooter>
    </>
  )
}

/** Cash put into or taken out of the drawer outside a sale (float top-up, bank drop, petty cash). */
export function CashMovementDialog({ open, ...rest }: MovementProps & { open: boolean }) {
  const move = useCashMovementMutation()
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!move.isPending) rest.onOpenChange(o) }}>
      <DialogContent>
        <CashMovementForm move={move} {...rest} />
      </DialogContent>
    </Dialog>
  )
}

type CloseProps = {
  onOpenChange: (open: boolean) => void
  session: RegisterSession & { cash?: SessionReport['cash']; no_sale_count?: number; blind?: boolean }
  onClosed?: (report: SessionReport) => void
}

/** REG1: the notes and coins a drawer is counted in, largest first. */
const DENOMINATIONS: Record<string, string[]> = {
  BDT: ['1000', '500', '200', '100', '50', '20', '10', '5', '2', '1'],
}
const DEFAULT_DENOMINATIONS = ['100', '50', '20', '10', '5', '2', '1']

/** value × count in whole cents (exact for ≤ 2 decimals), as a money string. */
function denominationTotal(rows: Denomination[]): string {
  const cents = rows.reduce((sum, r) => sum + Math.round(Number(r.value) * 100) * r.count, 0)
  return (cents / 100).toFixed(2)
}

/** REG1: a variance beyond the register's limit — the server's details, and the approval once given. */
type VarianceHold = { variance: string; limit: string }

function CloseSessionForm({ onOpenChange, session, onClosed, close }: CloseProps & { close: ReturnType<typeof useCloseSessionMutation> }) {
  const { t, money } = useI18n()
  const [counted, setCounted] = useState('')
  const [notes, setNotes] = useState('')
  // REG1: count by notes and coins instead of typing a total.
  const [byNotes, setByNotes] = useState(false)
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [hold, setHold] = useState<VarianceHold | null>(null)
  const [asking, setAsking] = useState(false)
  const [approvedBy, setApprovedBy] = useState<string | null>(null)
  const approvalId = useRef<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const expected = session.cash?.expected ?? null
  const values = DENOMINATIONS[session.currency] ?? DEFAULT_DENOMINATIONS
  const rows: Denomination[] = values.map((value) => ({ value, count: Math.max(0, Math.floor(Number(counts[value] ?? '0')) || 0) })).filter((r) => r.count > 0)
  const total = byNotes ? denominationTotal(rows) : counted.trim()
  const preview = expected !== null && validMoney(total) ? subtractDecimal(total, expected, 2) : null
  const tone = varianceTone(preview)

  const send = () => {
    close.mutate({ sessionId: session.id, input: { counted_cash: total, notes: notes.trim() || null, ...(byNotes ? { denominations: rows } : {}), ...(approvalId.current ? { approval_id: approvalId.current } : {}) } }, {
      onSuccess: (report) => {
        toast.success(t('registers.close.closed', { number: report.number }))
        onOpenChange(false)
        onClosed?.(report)
      },
      onError: (err) => {
        if (err instanceof ApiError && err.code === 'VARIANCE_APPROVAL_REQUIRED') {
          setHold({ variance: String(err.details.variance ?? ''), limit: String(err.details.limit ?? '') })
          return
        }
        setError(errorMessage(err))
      },
    })
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!validMoney(total) || (byNotes && rows.length === 0)) return setError(t('registers.close.countedRequired'))
    setError(null)
    setHold(null)
    send()
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('registers.close.title', { number: session.number })}</DialogTitle>
        <DialogDescription>
          {t('registers.close.count')} {expected !== null && <>{rich(t('registers.close.expected'), { amount: <span className="font-mono">{money(expected, session.currency)}</span> })}</>}
          {session.blind && <> {t('registers.close.blind')}</>}
          {/* POS1d: drawer openings without a sale this shift. */}
          {session.no_sale_count !== undefined && <> {t('registers.close.noSale')} <span data-testid="close-no-sale-count">{session.no_sale_count}</span>.</>}
        </DialogDescription>
      </DialogHeader>
      <form id="close-session-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {byNotes ? (
          <fieldset className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
            <legend className="mb-2 text-sm font-medium">{t('registers.close.byNotes')}</legend>
            {values.map((value, i) => (
              <div key={value} className="flex items-center gap-2">
                <Label htmlFor={`denomination-${value}`} className="w-14 shrink-0 text-right font-mono" aria-label={t('registers.close.denomination', { value })}>{value}</Label>
                <Input id={`denomination-${value}`} inputMode="numeric" className="font-mono" autoFocus={i === 0} value={counts[value] ?? ''} onChange={(e) => setCounts({ ...counts, [value]: e.target.value })} />
              </div>
            ))}
            <p className="col-span-full text-sm" data-testid="denomination-total">{t('registers.close.countedTotal', { amount: money(total, session.currency) })}</p>
          </fieldset>
        ) : (
          <FormField label={t('registers.close.counted')}>
            <Input inputMode="decimal" className="font-mono" autoFocus value={counted} onChange={(e) => setCounted(e.target.value)} />
          </FormField>
        )}
        <Button type="button" variant="link" size="sm" className="self-start px-0" onClick={() => setByNotes(!byNotes)}>
          {byNotes ? t('registers.close.byTotal') : t('registers.close.byNotes')}
        </Button>
        {preview !== null && tone && (
          <p className="text-sm" data-testid="variance-preview">
            {t('registers.close.variance')} <span className="font-mono">{money(preview, session.currency)}</span> · {tone.label}
          </p>
        )}
        <FormField label={t('registers.close.notes')}>
          <Textarea rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('registers.close.notesPlaceholder')} />
        </FormField>
        {hold && (
          <div role="alert" className="flex flex-col gap-2 rounded-md border border-warning/50 bg-warning/10 p-3 text-sm">
            <p>{t('registers.close.approvalNeeded', { variance: money(hold.variance, session.currency), limit: money(hold.limit, session.currency) })}</p>
            <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => setAsking(true)}>{t('registers.close.askManager')}</Button>
          </div>
        )}
        {approvedBy && <p className="text-sm text-success">{t('registers.close.approvedBy', { name: approvedBy })}</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </form>
      {asking && session.branch && (
        <VarianceApproval
          branchId={session.branch.id}
          sessionId={session.id}
          description={t('registers.close.approvalNeeded', { variance: money(hold?.variance ?? preview, session.currency), limit: money(hold?.limit, session.currency) })}
          onDone={(approval) => {
            setAsking(false)
            if (!approval) return
            approvalId.current = approval.id
            setApprovedBy(approval.approver.name)
            setHold(null)
            send()
          }}
        />
      )}
      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)} disabled={close.isPending}>{t('common.cancel')}</Button>
        <Button type="submit" form="close-session-form" disabled={close.isPending}>
          {close.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {t('registers.close.submit')}
        </Button>
      </DialogFooter>
    </>
  )
}

/**
 * REG1: a manager approves the close by PIN. Approvals are store-bound, so the branch's first
 * active store stands for the register's branch.
 */
function VarianceApproval({ branchId, sessionId, description, onDone }: { branchId: string; sessionId: string; description: string; onDone: (approval: { id: string; approver: { name: string } } | null) => void }) {
  const branches = useBranchesQuery({ page: 1, per_page: 100 })
  const store = branches.data?.items.find((b) => b.id === branchId)?.stores.find((s) => s.is_active && s.type !== 'warehouse') ?? null
  if (branches.isPending) return null
  return <ManagerApprovalDialog request={{ action: 'register_close', description, details: { session_id: sessionId } }} storeId={store?.id ?? null} onDone={onDone} />
}

/** End of shift: the cashier counts the drawer; the server freezes expected cash and the variance (Z report). */
export function CloseSessionDialog({ open, ...rest }: CloseProps & { open: boolean }) {
  const close = useCloseSessionMutation()
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!close.isPending) rest.onOpenChange(o) }}>
      <DialogContent>
        <CloseSessionForm close={close} {...rest} />
      </DialogContent>
    </Dialog>
  )
}
