import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowUpRightIcon,
  BanIcon,
  CheckIcon,
  ChevronDownIcon,
  HandCoinsIcon,
  Loader2Icon,
  MoreHorizontalIcon,
  PackageCheckIcon,
  PackageIcon,
  PanelRightIcon,
  PencilIcon,
  PhoneCallIcon,
  PrinterIcon,
  StoreIcon,
  Trash2Icon,
  TruckIcon,
  Undo2Icon,
  UserCheckIcon,
  type LucideIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useCan } from '@/features/auth/use-auth'
import { isRetryable, useIdempotencyKey } from '@/features/returns/api'
import {
  useBulkReasonMutation,
  useDeleteOrderPermanentlyMutation,
  useOrderPurgeCheckQuery,
  useWebOrderQuery,
  webOrderKeys,
  type BulkReasonAction,
  type BulkResult,
  type OrderPurgeCheck,
  type OrderPurgeHistory,
  type WebOrderAction,
  type WebOrderRow,
} from '@/features/web-orders/api'
import { OrderActionDialog } from '@/features/web-orders/components/order-action-dialog'
import { actionLabel, bulkChangeErrorLabel, orderMenuSteps, printPath, type MenuStep } from '@/features/web-orders/orders'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { fieldErrorMap } from '@/lib/forms'
import { isZeroDecimal } from '@/lib/money'

type OrderRef = { id: string; number: string }

/**
 * WO1: the reason asked before cancelling or sending orders back to pending: one order (a list row)
 * or the selected ones. Each order is changed on its own; `onDone` gets every order's outcome.
 */
export function ReasonDialog({ action, orders, onClose, onDone }: { action: BulkReasonAction; orders: OrderRef[]; onClose: () => void; onDone: (results: BulkResult[]) => void }) {
  const t = useT()
  const mutation = useBulkReasonMutation()
  const idempotency = useIdempotencyKey()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | undefined>()
  const cancel = action === 'cancel'
  const count = orders.length
  const single = count === 1 ? orders[0]!.number : null

  const title = cancel
    ? single ? t('webOrders.do.cancel.title', { number: single }) : t('webOrders.bulk.cancelTitle', { count })
    : single ? t('webOrders.do.backToPending.title', { number: single }) : t('webOrders.bulk.pendingTitle', { count })
  const description = cancel
    ? single ? t('webOrders.do.cancel.description', { stock: t('webOrders.do.cancel.stock') }) : t('webOrders.bulk.cancelText')
    : t('webOrders.do.backToPending.description')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!reason.trim() || mutation.isPending) return
    const orderIds = orders.map((o) => o.id)
    const body = { action, orderIds, reason: reason.trim() }
    setError(undefined)
    mutation.mutate(
      { ...body, idempotencyKey: idempotency.keyFor(body) },
      {
        onSuccess: (results) => {
          idempotency.settle()
          onDone(results)
        },
        onError: (err) => {
          idempotency.settle(err)
          if (err instanceof ApiError && err.code === 'VALIDATION_FAILED') {
            setError(fieldErrorMap(err).reason ?? errorMessage(err))
            return
          }
          toast.error(errorMessage(err))
          if (isRetryable(err)) toast.message(t('webOrders.retrySafely'))
        },
      },
    )
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !mutation.isPending) onClose() }}>
      <DialogContent onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form id="order-reason-form" noValidate onSubmit={submit}>
          <FormField label={t('webOrders.form.reason')} error={error} hint={cancel ? t('webOrders.do.cancel.reasonHint') : t('webOrders.do.backToPending.reasonHint')} required>
            <Textarea
              autoFocus
              rows={3}
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={cancel ? t('webOrders.do.cancel.placeholder') : t('webOrders.do.backToPending.placeholder')}
            />
          </FormField>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>{cancel ? t('webOrders.do.cancel.keep') : t('common.back')}</Button>
          <Button type="submit" form="order-reason-form" variant={cancel ? 'destructive' : 'default'} disabled={mutation.isPending || !reason.trim()}>
            {mutation.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {cancel ? (single ? t('webOrders.action.cancel') : t('webOrders.bulk.cancelButton', { count })) : single ? t('webOrders.action.back_to_pending') : t('webOrders.bulk.pendingButton', { count })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** WO1: each order's outcome of a bulk cancel / back to pending. */
export function ChangeResultDialog({ action, results, onClose }: { action: BulkReasonAction; results: BulkResult[]; onClose: () => void }) {
  const t = useT()
  const cancel = action === 'cancel'
  const done = results.filter((r) => r.ok).length
  const refused = results.length - done
  const summary = cancel
    ? refused === 0 ? t('webOrders.bulk.cancelled', { count: done }) : t('webOrders.bulk.cancelledSome', { count: done, refused })
    : refused === 0 ? t('webOrders.bulk.pendingDone', { count: done }) : t('webOrders.bulk.pendingDoneSome', { count: done, refused })
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{cancel ? t('webOrders.bulk.cancelResultTitle') : t('webOrders.bulk.pendingResultTitle')}</DialogTitle>
          <DialogDescription>{summary}</DialogDescription>
        </DialogHeader>
        <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto text-sm" aria-label={t('webOrders.bulk.results')}>
          {results.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-1 last:border-0">
              {r.number ? <Link to={`/web-orders/${r.id}`} className="font-mono underline-offset-4 hover:underline">{r.number}</Link> : <span className="text-muted-foreground">{t('webOrders.bulk.unknownOrder')}</span>}
              {r.ok ? (
                <Badge variant={cancel ? 'destructive' : 'warning'}>{cancel ? t('webOrders.status.cancelled') : t('webOrders.status.pending_confirmation')}</Badge>
              ) : (
                <span className="text-destructive">{t('webOrders.bulk.notChanged', { reason: bulkChangeErrorLabel(r.error_code, r.message) })}</span>
              )}
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button onClick={onClose}>{t('common.done')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * WO1 / WD1: "Delete permanently" asks the server first. A clean cancelled order (no money, parcel,
 * return, coupon, points or review) is deleted after one confirmation. Any other order — open,
 * shipped, delivered, paid or on a COD remittance — shows what goes and what stays, offers to put
 * the stock it still holds back, and is deleted only once its number is typed.
 * Keep it mounted (`order={null}` = closed): the confirm closes the dialog before the answer comes.
 */
export function DeleteOrderDialog({ order, onClose, onDeleted }: { order: OrderRef | null; onClose: () => void; onDeleted: () => void }) {
  const t = useT()
  const check = useOrderPurgeCheckQuery(order?.id ?? null)
  const purge = useDeleteOrderPermanentlyMutation()
  const queryClient = useQueryClient()
  if (!order) return null

  // A failed check falls back to the plain question: the delete answers for itself.
  const reason = check.data && !check.data.deletable ? (check.data.reason ?? 'other') : null
  const careful = check.data?.deletable === true && check.data.clean === false

  const del = (options: { restock?: boolean; confirmNumber?: string } = {}) =>
    purge.mutate({ id: order.id, ...options }, {
      onSuccess: () => {
        toast.success(t('webOrders.purge.done', { number: order.number }))
        onDeleted()
        queryClient.removeQueries({ queryKey: webOrderKeys.detail(order.id) })
      },
      onError: (e) => {
        onClose()
        toast.error(errorMessage(e))
      },
    })

  if (careful && check.data) {
    return <CarefulDeleteDialog key={order.id} order={order} check={check.data} pending={purge.isPending} onClose={onClose} onConfirm={del} />
  }
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !purge.isPending && onClose()}
      title={reason ? t('webOrders.purge.blockedTitle', { number: order.number }) : t('webOrders.purge.title', { number: order.number })}
      description={check.isPending ? t('webOrders.purge.checking') : reason ? t(`webOrders.purge.blocked.${reason}`) : t('webOrders.purge.description')}
      confirmLabel={reason ? t('common.close') : t('webOrders.purge.confirm')}
      destructive={!reason}
      pending={check.isPending || purge.isPending}
      onConfirm={reason ? onClose : () => del()}
    />
  )
}

/** WD1: an order with history — what goes, what stays, the stock and the typed number. */
function CarefulDeleteDialog({ order, check, pending, onClose, onConfirm }: {
  order: OrderRef
  check: OrderPurgeCheck
  pending: boolean
  onClose: () => void
  onConfirm: (options: { restock?: boolean; confirmNumber?: string }) => void
}) {
  const { t, money } = useI18n()
  const [typed, setTyped] = useState('')
  const [restock, setRestock] = useState(check.restock ?? false)
  const history = check.history ?? []
  const has = (h: OrderPurgeHistory) => history.includes(h)
  const matches = typed.trim().toUpperCase() === order.number.toUpperCase()
  const left = check.status === 'shipped' || check.status === 'delivered'
  const paid = check.paid_total ?? '0'
  const refunded = check.refunded_total ?? '0'

  const goes = [
    t('webOrders.purge.goes.order'),
    has('shipment') && t('webOrders.purge.goes.shipment'),
    has('returns') && t('webOrders.purge.goes.returns'),
    has('promotions') && t('webOrders.purge.goes.promotions'),
  ].filter((line): line is string => !!line)
  const stays = [
    has('money') && (isZeroDecimal(refunded)
      ? t('webOrders.purge.stays.money', { paid: money(paid) })
      : t('webOrders.purge.stays.moneyRefunded', { paid: money(paid), refunded: money(refunded) })),
    has('remittance') && t('webOrders.purge.stays.remittance', { number: check.remittance ?? '' }),
    has('loyalty') && t('webOrders.purge.stays.loyalty'),
    has('reviews') && t('webOrders.purge.stays.reviews'),
    t('webOrders.purge.stays.stock'),
  ].filter((line): line is string => !!line)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!matches || pending) return
    onConfirm({ restock: check.holds_stock ? restock : false, confirmNumber: typed.trim() })
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-md">
        <form onSubmit={submit} className="grid gap-4">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('webOrders.purge.title', { number: order.number })}</AlertDialogTitle>
            <AlertDialogDescription>{t('webOrders.purge.carefulDescription')}</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid gap-3 text-sm">
            <section aria-labelledby="purge-goes">
              <h3 id="purge-goes" className="font-medium">{t('webOrders.purge.goesTitle')}</h3>
              <ul className="mt-1 list-disc space-y-0.5 ps-5 text-muted-foreground" data-testid="purge-goes">
                {goes.map((line) => <li key={line}>{line}</li>)}
              </ul>
            </section>
            <section aria-labelledby="purge-stays">
              <h3 id="purge-stays" className="font-medium">{t('webOrders.purge.staysTitle')}</h3>
              <ul className="mt-1 list-disc space-y-0.5 ps-5 text-muted-foreground" data-testid="purge-stays">
                {stays.map((line) => <li key={line}>{line}</li>)}
              </ul>
            </section>
            {check.holds_stock && (
              <div className="flex items-start gap-2">
                <Checkbox id="purge-restock" checked={restock} onCheckedChange={(on) => setRestock(on === true)} aria-describedby="purge-restock-hint" className="mt-0.5" />
                <div className="grid gap-0.5">
                  <Label htmlFor="purge-restock">{t('webOrders.purge.restock')}</Label>
                  <p id="purge-restock-hint" className="text-xs text-muted-foreground">{t(left ? 'webOrders.purge.restockLeft' : 'webOrders.purge.restockHeld')}</p>
                </div>
              </div>
            )}
            <div className="grid gap-1.5">
              <Label htmlFor="purge-number">{t('webOrders.purge.typeNumber', { number: order.number })}</Label>
              <Input id="purge-number" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} placeholder={order.number} className="font-mono" />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>{t('common.cancel')}</AlertDialogCancel>
            <Button type="submit" variant="destructive" disabled={!matches || pending}>
              {pending && <Loader2Icon className="animate-spin" />} {t('webOrders.purge.confirm')}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  )
}

const STEP_ICONS: Record<MenuStep, LucideIcon> = {
  confirm: PhoneCallIcon,
  confirm_payment: CheckIcon,
  process: PackageIcon,
  ship: TruckIcon,
  ready: StoreIcon,
  deliver: PackageCheckIcon,
  deliver_direct: UserCheckIcon,
  record_cod_payment: HandCoinsIcon,
  back_to_pending: Undo2Icon,
  cancel: BanIcon,
  edit: PencilIcon,
}

/** A menu entry that cannot be used now: greyed, with the reason under its name. */
function BlockedItem({ icon: Icon, label, reason }: { icon: LucideIcon; label: string; reason: string }) {
  return (
    <DropdownMenuItem disabled className="items-start" title={reason}>
      <Icon className="mt-0.5" />
      <span className="flex flex-col">
        <span>{label}</span>
        <span className="max-w-64 text-xs text-muted-foreground">{reason}</span>
      </span>
    </DropdownMenuItem>
  )
}

type RowMenuProps = {
  row: Pick<WebOrderRow, 'id' | 'number' | 'status' | 'fulfilment'>
  /** What the order page needs to come back to the list. */
  listState?: unknown
  onQuickView: (id: string) => void
}

/**
 * WO1/WO2: a list row's ⋯ menu: open or quick-view the order, every step the order page offers
 * (loaded with the order when the menu opens; the main steps not reached yet are greyed with the
 * reason), edit, print, and delete for good (WD1: any order). Each step opens the order page's
 * own dialog, so the same checks, refunds and safe retries apply; the list updates by itself.
 */
export function OrderRowMenu({ row, listState, onQuickView }: RowMenuProps) {
  const { t } = useI18n()
  const can = useCan()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  // Loaded on first opening and kept, so a dialog keeps its order after the menu closes.
  const [wanted, setWanted] = useState(false)
  const detail = useWebOrderQuery(wanted ? row.id : undefined)
  const [action, setAction] = useState<WebOrderAction | null>(null)
  const [deleting, setDeleting] = useState(false)
  const order = detail.data
  const steps = order ? orderMenuSteps(order, { manage: can('web_orders.manage'), edit: can('web_orders.edit'), refund: can('web_orders.refund') }) : []
  const fulfilment = order?.fulfilment ?? row.fulfilment

  const pick = (step: MenuStep) => {
    if (step === 'edit') void navigate(`/web-orders/${row.id}/edit`, { state: listState })
    else setAction(step)
  }

  return (
    <>
      <DropdownMenu open={open} onOpenChange={(o) => { setOpen(o); if (o) setWanted(true) }}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={t('webOrders.rowMenu', { number: row.number })} title={t('webOrders.rowMenu', { number: row.number })}>
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-max min-w-52">
          <DropdownMenuItem asChild>
            <Link to={`/web-orders/${row.id}`} state={listState}><ArrowUpRightIcon /> {t('webOrders.menu.open')}</Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onQuickView(row.id)}><PanelRightIcon /> {t('webOrders.menu.quickView')}</DropdownMenuItem>
          {detail.isPending ? (
            <DropdownMenuItem disabled><Loader2Icon className="animate-spin" /> {t('webOrders.menu.loading')}</DropdownMenuItem>
          ) : detail.error ? (
            <DropdownMenuItem disabled className="text-destructive">{errorMessage(detail.error)}</DropdownMenuItem>
          ) : (
            steps.length > 0 && (
              <>
                <DropdownMenuSeparator />
                {steps.map(({ step, blocked }) => {
                  const Icon = STEP_ICONS[step]
                  const label = step === 'edit' ? t('webOrders.detail.edit') : actionLabel(step, fulfilment)
                  if (blocked) return <BlockedItem key={step} icon={Icon} label={label} reason={blocked} />
                  return (
                    <DropdownMenuItem key={step} variant={step === 'cancel' ? 'destructive' : 'default'} onSelect={() => pick(step)}>
                      <Icon /> {label}
                    </DropdownMenuItem>
                  )
                })}
              </>
            )
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void navigate(printPath([row.id], 'packing_slip'))}><PrinterIcon /> {t('webOrders.menu.packingSlip')}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void navigate(printPath([row.id], 'invoice'))}><PrinterIcon /> {t('webOrders.menu.invoice')}</DropdownMenuItem>
          {can('web_orders.manage') && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}><Trash2Icon /> {t('webOrders.purge.button')}</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {action && order && <OrderActionDialog key={action} order={order} action={action} onClose={() => setAction(null)} />}
      <DeleteOrderDialog order={deleting ? row : null} onClose={() => setDeleting(false)} onDeleted={() => setDeleting(false)} />
    </>
  )
}

/** WO2: the steps the selected orders' Actions menu offers. WO4: shipped, delivered, delivered without a courier, delete. */
export type BulkStep = 'confirm' | 'process' | 'pickup' | 'ship' | 'deliver' | 'deliver_direct' | 'back_to_pending' | 'cancel' | 'delete'
const BULK_STEPS: BulkStep[] = ['confirm', 'process', 'pickup', 'ship', 'deliver', 'deliver_direct', 'back_to_pending', 'cancel', 'delete']
const BULK_ICONS: Record<BulkStep, LucideIcon> = {
  confirm: PhoneCallIcon,
  process: PackageIcon,
  pickup: TruckIcon,
  ship: TruckIcon,
  deliver: PackageCheckIcon,
  deliver_direct: UserCheckIcon,
  back_to_pending: Undo2Icon,
  cancel: BanIcon,
  delete: Trash2Icon,
}
const BULK_LABELS = {
  confirm: 'webOrders.bulk.confirmButton',
  process: 'webOrders.bulkMenu.process',
  pickup: 'webOrders.pickup.button',
  ship: 'webOrders.bulkMenu.ship',
  deliver: 'webOrders.bulkMenu.deliver',
  deliver_direct: 'webOrders.bulkMenu.deliver_direct',
  back_to_pending: 'webOrders.bulk.pendingButton',
  cancel: 'webOrders.bulk.cancelButton',
  delete: 'webOrders.bulkMenu.delete',
} as const

/**
 * WO2: one Actions menu for the selected orders: each step with the number of selected orders it can
 * take; a step none of them can take is greyed with why. `pickup` only with an API-linked courier.
 */
export function BulkActionsMenu({ ids, canPickup, busy, onStep }: { ids: Record<BulkStep, string[]>; canPickup: boolean; busy: boolean; onStep: (step: BulkStep) => void }) {
  const t = useT()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" disabled={busy}>
          {busy && <Loader2Icon data-icon="inline-start" className="animate-spin" />} {t('webOrders.bulkMenu.button')} <ChevronDownIcon data-icon="inline-end" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-max min-w-56">
        {BULK_STEPS.filter((s) => s !== 'pickup' || canPickup).map((step) => {
          const count = ids[step].length
          const Icon = BULK_ICONS[step]
          const label = t(BULK_LABELS[step], { count })
          if (count === 0) return <BlockedItem key={step} icon={Icon} label={label} reason={t(`webOrders.bulkMenu.none.${step}`)} />
          return (
            <DropdownMenuItem key={step} variant={step === 'cancel' || step === 'delete' ? 'destructive' : 'default'} onSelect={() => onStep(step)}>
              <Icon /> {label}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
