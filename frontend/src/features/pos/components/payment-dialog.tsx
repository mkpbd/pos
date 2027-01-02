import { useState } from 'react'
import { Loader2Icon, PlusIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { pointsFor, pointsValue } from '@/features/loyalty/api'
import { PAYMENT_METHODS, type CreditPass, type PaymentMethod, type PricedCart } from '@/features/pos/api'
import type { CreditApproval } from '@/features/pos/cart-store'
import { cashRounding, payableTotal } from '@/features/pos/cash-rounding'
import { GiftCardCodeField, StoreCreditNote } from '@/features/pos/components/stored-value-tender'
import { allocate, checkedCard, storedValueProblem, type TenderRow } from '@/features/pos/stored-value-tenders'
import { lookupGiftCard, normalizeGiftCode, tenderProblem } from '@/features/pos/stored-value-api'
import { useManagerApproval } from '@/features/pos/manager-approval-context'
import { ApiError } from '@/lib/api/client'
import { compareDecimal, isZeroDecimal, MONEY_PATTERN, subtractDecimal, sumDecimals } from '@/lib/money'
import { errorMessage } from '@/i18n/api-errors'
import { currentI18n, useI18n } from '@/i18n/use-i18n'
import { methodLabel, walletLabel } from '@/i18n/labels'
import { MOBILE_WALLETS, type MobileWallet } from '@/lib/payment-methods'

type Tender = TenderRow

let tenderIds = 0
const tender = (method: PaymentMethod, amount: string): Tender => ({ id: ++tenderIds, method, amount, reference: '' })

/** POS1b: the selected customer's store credit (`balance` null = not known to this user). */
export type StoreCreditTender = { balance: string | null }

/** The selected customer's redeemable points, when the loyalty program is on. */
export type LoyaltyTender = { points: number; pointValue: string; minRedeemPoints: number }

const METHODS = Object.keys(PAYMENT_METHODS) as PaymentMethod[]
const WALLETS = Object.keys(MOBILE_WALLETS) as MobileWallet[]

/** Whole points whose value fits in `amount` (floor). */
function maxWholePoints(amount: string, pointValue: string): number {
  const cents = (v: string) => {
    const [i = '0', f = ''] = v.split('.')
    return BigInt(i + (f + '00').slice(0, 2))
  }
  const value = cents(pointValue)
  return value === 0n ? 0 : Number(cents(amount) / value)
}

/** Why a loyalty tender is not acceptable, or null. */
function loyaltyProblem(amount: string, loyalty: LoyaltyTender | null | undefined, currency: string): string | null {
  const { t, money } = currentI18n()
  if (!loyalty) return t('pay.error.noPoints')
  const points = pointsFor(amount, loyalty.pointValue)
  if (points === null) return t('pay.error.pointSteps', { value: money(loyalty.pointValue, currency) })
  if (points < loyalty.minRedeemPoints) return t('pay.error.minPoints', { points: String(loyalty.minRedeemPoints) })
  if (points > loyalty.points) return t('pay.error.pointsAvailable', { points: String(loyalty.points), value: money(pointsValue(loyalty.points, loyalty.pointValue), currency) })
  return null
}

/** Smallest multiple of `step` (whole currency units) that is ≥ amount, e.g. 1,987.20 → 2,000. */
function roundUp(amount: string, step: number): string {
  const cents = BigInt(amount.replace('.', ''))
  const unit = BigInt(step * 100)
  const up = ((cents + unit - 1n) / unit) * unit
  return `${up / 100n}.00`
}

const positive = (v: string) => MONEY_PATTERN.test(v.trim()) && !/^0+(\.0+)?$/.test(v.trim())

/**
 * Takes the payments for a priced cart: any mix of cash, card, mobile banking, loyalty points and
 * (POS1b) the customer's store credit or gift cards (checked by code first). Shows what
 * is still due or the change to hand back. The server settles the payments again.
 * CT1: a due outside the customer's credit terms needs a manager's PIN, or the seller's own say
 * when they hold `sales.credit_override`.
 */
export function PaymentDialog({
  open,
  onOpenChange,
  priced,
  canCredit,
  canOverrideCredit = false,
  creditApproval,
  onCreditApproval,
  loyalty,
  storeCredit,
  checkoutError,
  pending,
  onSubmit,
  exchange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  priced: PricedCart
  canCredit: boolean
  /** CT1: sales.credit_override — may let a due pass the customer's terms. */
  canOverrideCredit?: boolean
  /** CT1: a manager's approval already given for this cart. */
  creditApproval?: CreditApproval | null
  onCreditApproval?: (approval: CreditApproval) => void
  loyalty?: LoyaltyTender | null
  /** POS1b: offered only with a customer on the sale. */
  storeCredit?: StoreCreditTender | null
  /** POS1b: the last checkout refusal; store credit / gift card refusals show at their tender. */
  checkoutError?: unknown
  pending: boolean
  onSubmit: (payments: { method: PaymentMethod; amount: string; reference: string | null; wallet?: MobileWallet | null }[], credit: CreditPass) => void
  /** POS1c: an exchange — the returned items pay `applied` of the total; the tenders settle the rest. */
  exchange?: { applied: string; number: string } | null
}) {
  const { t: tr, money, date } = useI18n()
  const requestApproval = useManagerApproval()
  const [allowDue, setAllowDue] = useState(false)
  const [asking, setAsking] = useState(false)
  const total = exchange ? subtractDecimal(priced.total, exchange.applied, 2) : priced.total
  const [tenders, setTenders] = useState<Tender[]>(() => [tender('cash', total)])
  const [touched, setTouched] = useState(false)
  // POS1b: a refusal stays at its tender until a stored-value tender is changed.
  const [dismissedError, setDismissedError] = useState<unknown>(null)
  const [focusId, setFocusId] = useState<number | null>(null)
  const problem = checkoutError && checkoutError !== dismissedError ? tenderProblem(checkoutError, priced.currency) : null

  const valid = tenders.filter((t) => positive(t.amount))
  const tendered = sumDecimals(valid.map((t) => t.amount))
  const nonCash = sumDecimals(valid.filter((t) => t.method !== 'cash').map((t) => t.amount))
  // TM1: the cash part may be rounded to the shop's increment; the server rounds the same way.
  const rounding = cashRounding(total, nonCash, subtractDecimal(tendered, nonCash, 2), priced.cash_rounding)
  const payable = payableTotal(total, rounding)
  const remaining = subtractDecimal(payable, tendered, 2)
  const due = remaining.startsWith('-') ? '0.00' : remaining
  const change = remaining.startsWith('-') ? remaining.slice(1) : '0.00'
  const hasDue = compareDecimal(due, '0') > 0
  const canUsePoints = !!loyalty && loyalty.points >= Math.max(loyalty.minRedeemPoints, 1)
  const creditBalance = storeCredit?.balance ?? null
  const canUseCredit = !!priced.customer && !!storeCredit && (creditBalance === null || compareDecimal(creditBalance, '0') > 0)
  const methods = METHODS.filter((m) =>
    (m !== 'loyalty_points' || canUsePoints || tenders.some((t) => t.method === m))
    && (m !== 'store_credit' || canUseCredit || tenders.some((t) => t.method === m)))
  const pointsTender = valid.find((t) => t.method === 'loyalty_points')

  const tenderError =
    tenders.some((t) => t.amount.trim() !== '' && !positive(t.amount)) ? tr('pay.error.amounts')
    : tenders.filter((t) => t.method === 'loyalty_points').length > 1 ? tr('pay.error.onePoints')
    : valid.some((t) => t.method === 'mobile_banking' && !t.wallet) ? tr('pay.error.wallet')
    : valid.some((t) => (t.method === 'bank_transfer' || t.method === 'cheque') && !t.reference.trim()) ? tr('pay.error.reference')
    : pointsTender ? loyaltyProblem(pointsTender.amount.trim(), loyalty, priced.currency)
    : storedValueProblem(tenders, { hasCustomer: !!priced.customer, creditBalance, currency: priced.currency })
  const error =
    tenderError ? tenderError
    : compareDecimal(nonCash, total) > 0 ? tr('pay.error.nonCash')
    : hasDue && !priced.customer ? tr('pay.error.fullAmount')
    : null

  // CT1: the customer's terms, in the order the server checks them.
  const customer = hasDue ? priced.customer : null
  const terms = customer?.credit
  const termsProblem = !customer || !terms ? null
    : terms.overdue && !isZeroDecimal(terms.overdue) ? tr('pay.error.overdue', { name: customer.name, amount: money(terms.overdue, priced.currency), date: terms.pay_by ? date(terms.pay_by) : '' })
    : compareDecimal(due, terms.available) > 0 ? tr('pay.error.creditLimit', { amount: money(terms.available, priced.currency), name: customer.name })
    : null
  const creditProblem = customer && !canCredit ? tr('pay.error.noCredit') : termsProblem
  const approved = creditProblem && creditApproval && creditApproval.customerId === customer?.id && compareDecimal(due, creditApproval.due) <= 0 ? creditApproval : null
  const needsManager = !!creditProblem && !canOverrideCredit && !approved

  const set = (i: number, patch: Partial<Tender>) => setTenders((ts) => ts.map((t, j) => (j === i ? { ...t, ...patch } : t)))

  /** POS1b: a stored-value tender changed, so its checkout refusal no longer applies. */
  const touchStoredValue = () => { if (checkoutError) setDismissedError(checkoutError) }

  const changeMethod = (i: number, method: PaymentMethod) => {
    const current = tenders[i]
    if (!current || current.method === method) return
    if (current.method === 'store_credit' || current.method === 'gift_card') touchStoredValue()
    // The gift card code never moves to another method's reference.
    const reset = current.method === 'gift_card' || method === 'gift_card' ? { reference: '', check: undefined } : {}
    if (method === 'store_credit') {
      touchStoredValue()
      setTenders((ts) => allocate(ts.map((t, j) => (j === i ? { ...t, ...reset, method } : t)), current.id, creditBalance, total))
    } else if (method === 'gift_card') {
      setFocusId(current.id)
      set(i, { ...reset, method, amount: '' })
    } else {
      set(i, { ...reset, method })
    }
  }

  /** Adds a store credit tender up to the balance; the first cash / card tender keeps the rest. */
  const addStoreCredit = () => {
    const row = tender('store_credit', '')
    touchStoredValue()
    setTenders((ts) => allocate([row, ...ts], row.id, creditBalance, total))
  }

  const addGiftCard = () => {
    const row = tender('gift_card', '')
    setFocusId(row.id)
    setTenders((ts) => [...ts, row])
  }

  /** Looks the typed code up; a usable card takes up to its balance of what is still due. */
  const checkGiftCard = (id: number) => {
    const row = tenders.find((t) => t.id === id)
    const code = row ? normalizeGiftCode(row.reference) : ''
    if (!code) return
    touchStoredValue()
    const update = (patch: (t: Tender) => Tender) => setTenders((ts) => ts.map((t) => (t.id === id && normalizeGiftCode(t.reference) === code ? patch(t) : t)))
    update((t) => ({ ...t, check: { status: 'checking', code } }))
    lookupGiftCard(code).then(
      (card) => setTenders((ts) => {
        const current = ts.find((t) => t.id === id)
        if (!current || normalizeGiftCode(current.reference) !== code) return ts
        const next = ts.map((t) => (t.id === id ? { ...t, check: { status: 'checked' as const, code, card } } : t))
        const usable = card.usable && (!card.currency || card.currency === priced.currency) && card.balance !== null
        return usable ? allocate(next, id, card.balance, total) : next
      }),
      (failure: unknown) => update((t) => ({
        ...t,
        check: {
          status: 'failed',
          code,
          message: failure instanceof ApiError && failure.status === 429 ? tr('pay.error.tooManyChecks') : failure instanceof Error ? errorMessage(failure) : tr('pay.error.checkFailed'),
        },
      })),
    )
  }

  /** CT1: what goes with the due, asking the manager when it needs one; null = not allowed (yet). */
  const creditPass = async (): Promise<CreditPass | null> => {
    if (!creditProblem || !customer) return {}
    if (approved) return { credit_approval_id: approved.id }
    if (canOverrideCredit) return allowDue ? { credit_override: true } : null
    setAsking(true)
    const approval = await requestApproval({
      action: 'credit',
      description: [tr('pay.credit.request', { name: customer.name, amount: money(due, priced.currency) }), termsProblem].filter(Boolean).join(' '),
      details: { customer_id: customer.id, due },
    }).finally(() => setAsking(false))
    if (!approval) return null
    onCreditApproval?.({ id: approval.id, customerId: customer.id, due, approver: approval.approver.name })
    return { credit_approval_id: approval.id }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (error || pending || asking) return
    const credit = await creditPass()
    if (!credit) return
    onSubmit(valid.map((t) => ({
      method: t.method,
      amount: t.amount.trim(),
      reference: t.method === 'card' || t.method === 'mobile_banking' || t.method === 'bank_transfer' || t.method === 'cheque' ? t.reference.trim() || null
        : t.method === 'gift_card' ? normalizeGiftCode(t.reference)
        : null,
      ...(t.method === 'mobile_banking' ? { wallet: t.wallet || null } : {}),
    })), credit)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* UX-PS-02: a stray click outside must not throw away a split payment; Back to cart, × and Esc still close. */}
      <DialogContent className="sm:max-w-lg" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{tr('pay.title')}</DialogTitle>
          <DialogDescription>
            {tr('pay.totalToPay')} <span className="font-mono font-semibold text-foreground">{money(total, priced.currency)}</span>
            {priced.customer && ` · ${priced.customer.name}`}
            {exchange && (
              <span className="block" data-testid="exchange-credit">
                {tr('pay.exchangeCredit', { items: money(priced.total, priced.currency), number: exchange.number, credit: money(exchange.applied, priced.currency) })}
              </span>
            )}
          </DialogDescription>
        </DialogHeader>
        <form id="payment-form" onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-3">
          {tenders.map((t, i) => (
            <div key={t.id} className="grid grid-cols-[9rem_1fr_auto] items-start gap-2">
              <Select value={t.method} onValueChange={(v) => changeMethod(i, v as PaymentMethod)}>
                <SelectTrigger className="w-full" aria-label={tr('pay.method', { n: String(i + 1) })}><SelectValue /></SelectTrigger>
                <SelectContent>{methods.map((m) => <SelectItem key={m} value={m}>{methodLabel(tr, m)}</SelectItem>)}</SelectContent>
              </Select>
              <div className="flex flex-col gap-1">
                {t.method === 'gift_card' && (
                  <GiftCardCodeField
                    index={i}
                    tender={t}
                    currency={priced.currency}
                    autoFocus={focusId === t.id}
                    problem={problem}
                    onCodeChange={(reference) => { touchStoredValue(); set(i, { reference }) }}
                    onCheck={() => checkGiftCard(t.id)}
                  />
                )}
                <Input
                  aria-label={tr('pay.amount', { n: String(i + 1) })}
                  inputMode="decimal"
                  autoFocus={i === 0 && focusId === null}
                  className="font-mono"
                  value={t.amount}
                  disabled={t.method === 'gift_card' && !checkedCard(t)?.usable && t.amount === ''}
                  onChange={(e) => {
                    if (t.method === 'store_credit' || t.method === 'gift_card') touchStoredValue()
                    set(i, { amount: e.target.value })
                  }}
                  onFocus={(e) => e.target.select()}
                />
                {t.method === 'store_credit' && <StoreCreditNote balance={creditBalance} currency={priced.currency} problem={problem} />}
                {t.method === 'mobile_banking' && (
                  <Select value={t.wallet || undefined} onValueChange={(v) => set(i, { wallet: v as MobileWallet })}>
                    <SelectTrigger className="w-full" aria-label={tr('pay.wallet', { n: String(i + 1) })} aria-invalid={touched && !t.wallet}>
                      <SelectValue placeholder={tr('common.wallet.choose')} />
                    </SelectTrigger>
                    <SelectContent>{WALLETS.map((w) => <SelectItem key={w} value={w}>{walletLabel(tr, w)}</SelectItem>)}</SelectContent>
                  </Select>
                )}
                {(t.method === 'card' || t.method === 'mobile_banking' || t.method === 'bank_transfer' || t.method === 'cheque') && (
                  <Input
                    aria-label={tr('pay.reference', { n: String(i + 1) })}
                    aria-invalid={touched && (t.method === 'bank_transfer' || t.method === 'cheque') && !t.reference.trim()}
                    placeholder={tr(t.method === 'mobile_banking' ? 'pay.trxPlaceholder' : t.method === 'cheque' ? 'pay.chequePlaceholder' : t.method === 'bank_transfer' ? 'pay.transferPlaceholder' : 'pay.referencePlaceholder')}
                    value={t.reference}
                    onChange={(e) => set(i, { reference: e.target.value })}
                  />
                )}
                {t.method === 'loyalty_points' && loyalty && (
                  <p className="text-xs text-muted-foreground">
                    {tr('pay.pointsLine', { points: String(pointsFor(t.amount.trim(), loyalty.pointValue) ?? '?'), available: String(loyalty.points), value: money(loyalty.pointValue, priced.currency) })}
                  </p>
                )}
              </div>
              <Button type="button" variant="ghost" size="icon" aria-label={tr('pay.remove', { n: String(i + 1) })} disabled={tenders.length === 1} onClick={() => {
                if (t.method === 'store_credit' || t.method === 'gift_card') touchStoredValue()
                setTenders((ts) => ts.filter((_, j) => j !== i))
              }}>
                <Trash2Icon />
              </Button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setTenders((ts) => [...ts, tender('card', hasDue ? due : '')])}>
              <PlusIcon data-icon="inline-start" /> {tr('pay.split')}
            </Button>
            {canUseCredit && !tenders.some((t) => t.method === 'store_credit') && (
              <Button type="button" variant="outline" size="sm" onClick={addStoreCredit}>
                {tr('pay.storeCredit')}{creditBalance !== null && ` (${money(creditBalance)})`}
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" onClick={addGiftCard}>
              {tr('pay.giftCard')}
            </Button>
            {canUsePoints && loyalty && !tenders.some((t) => t.method === 'loyalty_points') && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  // As many whole points as the balance and the total allow; the rest stays in the first tender.
                  const affordable = Math.min(loyalty.points, maxWholePoints(total, loyalty.pointValue))
                  if (affordable < Math.max(loyalty.minRedeemPoints, 1)) return
                  const amount = pointsValue(affordable, loyalty.pointValue)
                  const pointsRow: Tender = tender('loyalty_points', amount)
                  setTenders((ts) => [pointsRow, ...ts.map((t, j) => (j === 0 ? { ...t, amount: subtractDecimal(total, amount, 2) } : t))].filter((t) => t === pointsRow || !/^0+(\.0+)?$/.test(t.amount)))
                }}
              >
                {tr('pay.usePoints', { points: String(loyalty.points) })}
              </Button>
            )}
            {/* PT1: 810 rounds up to 1,000 by both 500 and 1,000; each amount is offered once, the exact total never (it is already filled in). */}
            {tenders.length === 1 && tenders[0]?.method === 'cash' && [...new Set([100, 500, 1000].map((step) => roundUp(total, step)))].filter((amount) => compareDecimal(amount, total) !== 0).map((amount) => {
              return (
                <Button key={amount} type="button" variant="secondary" size="sm" className="font-mono" onClick={() => set(0, { amount })}>
                  {money(amount)}
                </Button>
              )
            })}
          </div>

          <dl className="grid grid-cols-2 gap-1 rounded-md border p-3 text-sm">
            {!isZeroDecimal(rounding) && (
              <>
                <dt className="text-muted-foreground">{tr('pay.rounding')}</dt>
                <dd className="text-right font-mono" data-testid="cash-rounding">{rounding.startsWith('-') ? '−' : '+'}{money(rounding.replace('-', ''), priced.currency)}</dd>
                <dt className="text-muted-foreground">{tr('pay.payable')}</dt>
                <dd className="text-right font-mono" data-testid="payable-total">{money(payable, priced.currency)}</dd>
              </>
            )}
            <dt className="text-muted-foreground">{tr('pay.tendered')}</dt>
            <dd className="text-right font-mono">{money(tendered, priced.currency)}</dd>
            {hasDue ? (
              <>
                <dt className="font-medium text-amber-600 dark:text-amber-400">{tr('pay.balanceDue')}</dt>
                <dd className="text-right font-mono font-semibold text-amber-600 dark:text-amber-400">{money(due, priced.currency)}</dd>
                {terms?.due_date && (
                  <>
                    <dt className="text-muted-foreground">{tr('pay.payBy')}</dt>
                    <dd className="text-right" data-testid="pay-by">{date(terms.due_date)}</dd>
                  </>
                )}
              </>
            ) : (
              <>
                <dt className="font-medium">{tr('pay.change')}</dt>
                <dd className="text-right font-mono text-lg font-semibold" data-testid="change-due">{money(change, priced.currency)}</dd>
              </>
            )}
          </dl>
          {!error && creditProblem && (
            <div className="flex flex-col gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm" role="status" data-testid="credit-terms">
              <p>{creditProblem}</p>
              {!canCredit && termsProblem && <p>{termsProblem}</p>}
              {approved ? <p className="font-medium">{tr('pay.credit.approved', { name: approved.approver })}</p>
                : canOverrideCredit ? (
                  <div className="flex items-center gap-2">
                    <Checkbox id="allow-due" checked={allowDue} aria-invalid={touched && !allowDue} onCheckedChange={(v) => setAllowDue(v === true)} />
                    <Label htmlFor="allow-due">{tr('pay.credit.allow')}</Label>
                  </div>
                ) : <p>{tr('pay.credit.managerHint')}</p>}
            </div>
          )}
          {touched && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {!touched && error && hasDue && <p className="text-sm text-muted-foreground">{error}</p>}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{tr('pay.backToCart')}</Button>
          <Button type="submit" form="payment-form" disabled={pending || asking || (!error && !!creditProblem && canOverrideCredit && !approved && !allowDue)}>
            {pending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {!error && needsManager ? tr('pay.credit.askManager') : exchange ? tr('pay.completeExchange') : tr('pay.completeSale')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
