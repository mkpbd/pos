import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeftRightIcon, HistoryIcon, ImageIcon, ImageOffIcon, Loader2Icon, LockIcon, Maximize2Icon, Minimize2Icon, PackageCheckIcon, PauseIcon, ScanBarcodeIcon, ShoppingCartIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { StoreSelect } from '@/components/common/store-select'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useBranchesQuery } from '@/features/branches/api'
import { useLoyaltyBalancesQuery, useLoyaltySettingsQuery } from '@/features/loyalty/api'
import { itemLabel, lookupCode, useCheckoutMutation, useHoldMutation, usePriceQuery, type CreditPass, type HeldSale, type PaymentMethod, type PosItem, type PricedCart } from '@/features/pos/api'
import { cartOps, toCartInput, usePosCart, type LineInfo } from '@/features/pos/cart-store'
import { CartLines, CartTotals } from '@/features/pos/components/cart-panel'
import { CouponField } from '@/features/pos/components/coupon-field'
import { CustomerPicker } from '@/features/pos/components/customer-picker'
import { SalespersonPicker } from '@/features/pos/components/salesperson-picker'
import { ExchangeBanner, ExchangePayLabel } from '@/features/pos/components/exchange-banner'
import { ExchangeCheckout } from '@/features/pos/components/exchange-checkout'
import { ExchangeDialog } from '@/features/pos/components/exchange-dialog'
import { withExchange, withoutExchange } from '@/features/pos/exchange'
import { useExchangePending } from '@/features/pos/exchange-api'
import { HeldSalesSheet } from '@/features/pos/components/held-sales-sheet'
import { ManagerApprovalProvider } from '@/features/pos/components/manager-approval'
import { PaymentDialog, type LoyaltyTender, type StoreCreditTender } from '@/features/pos/components/payment-dialog'
import { CollectDue } from '@/features/pos/components/collect-due'
import { StoredValueMenu } from '@/features/pos/components/stored-value-menu'
import { LayawayDialog } from '@/features/pos/components/layaway-dialog'
import { useLayawaySettingsQuery } from '@/features/layaways/api'
import { codeFingerprint, storeCreditKey, tenderProblem, useStoreCreditQuery } from '@/features/pos/stored-value-api'
import { PriceFlow, type PriceTarget } from '@/features/pos/components/price-flow'
import { PricingProblem } from '@/features/pos/components/pricing-problem'
import { CategoryBar, ProductGrid } from '@/features/pos/components/product-grid'
import { RecentSalesSheet } from '@/features/pos/components/recent-sales-sheet'
import { RegisterSessionBar } from '@/features/pos/components/register-session-bar'
import { TillLockScreen } from '@/features/pos/components/till-lock-screen'
import { hasTillPin } from '@/features/pos/till-api'
import { isCreditApprovalProblem, isCreditTermsProblem, isTillProblem } from '@/features/pos/till-helpers'
import { AUTO_LOCK_MS, useIdleTimer, useTillLockStore } from '@/features/pos/till-lock'
import { MAX_TIMES, splitTimes, timesUnits, TOOL_LABEL, useTillViewStore } from '@/features/pos/till-view'
import { useCurrentSessionQuery } from '@/features/registers/api'
import type { Sale } from '@/features/sales/api'
import { TillMenu } from '@/features/pos/components/till-menu'
import { TillReceiptDialog } from '@/features/pos/components/till-receipt-dialog'
import { api, ApiError } from '@/lib/api/client'
import { compareDecimal, isZeroDecimal, trimDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { useSessionStore } from '@/stores/session-store'
import { errorMessage } from '@/i18n/api-errors'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/use-i18n'

/**
 * The POS terminal (critical workflows #3, #4, #8). Keyboard first:
 *   F2 search / scan · F4 customer · F8 hold · F9 pay · Esc clear search.
 * Barcode scanners type the code and press Enter. Every amount shown comes from the server.
 *
 * POS1a: the till locks (button, or after 5 minutes without input) and unlocks with the cashier's
 * PIN; another cashier can take over from the lock screen. A new cashier gets a fresh terminal.
 */
export function PosTerminalPage() {
  const me = useAuth()
  const branchId = useSessionStore((s) => s.activeBranchId) ?? ''
  const locked = useTillLockStore((s) => s.lockedUserId === me.user.id)

  return locked ? <TillLockScreen me={me} branchId={branchId} /> : <PosTerminal key={me.user.id} />
}

function PosTerminal() {
  const { t, money, date } = useI18n()
  const branchId = useSessionStore((s) => s.activeBranchId) ?? ''
  const can = useCan()
  const me = useAuth()
  const { cart, apply } = usePosCart(branchId)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [scanning, setScanning] = useState(false)
  const [customerOpen, setCustomerOpen] = useState(false)
  const [heldOpen, setHeldOpen] = useState(false)
  const [recentOpen, setRecentOpen] = useState(false)
  const [paying, setPaying] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [completed, setCompleted] = useState<Sale | null>(null)
  const [openingRegister, setOpeningRegister] = useState(false)
  // POS1c: the exchange dialog (find the invoice, choose what comes back).
  const [startingExchange, setStartingExchange] = useState(false)
  // LAY1: put the cart on layaway (deposit now, goods set aside, rest by the due date).
  const [layingAway, setLayingAway] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const cartRef = useRef<HTMLElement>(null)
  // PT1: "3*" before a code or a search adds the next product 3 times; the grid searches the rest.
  const { times, rest: searchText, bad: badTimes } = splitTimes(search)
  const debouncedSearch = useDebouncedValue(searchText, 300)
  const { fullScreen, setFullScreen, compact, setCompact } = useTillViewStore()

  const branches = useBranchesQuery({ page: 1, per_page: 100, is_active: true })
  const defaultStore = branches.data?.items.find((b) => b.id === branchId)?.stores.filter((s) => s.is_active).sort((a, b) => (a.type === b.type ? 0 : a.type === 'store' ? -1 : 1))[0]
  useEffect(() => {
    if (!cart.storeId && defaultStore) apply((c) => ({ ...c, storeId: defaultStore.id }))
  }, [cart.storeId, defaultStore, apply])

  const cartInput = useMemo(() => toCartInput(cart), [cart])
  const debouncedCart = useDebouncedValue(cartInput, 200)
  const price = usePriceQuery(debouncedCart)
  const priced = cartInput && price.data && !price.isError ? price.data : undefined
  const pricingCurrent = !!cartInput && debouncedCart === cartInput && !price.isFetching && !price.isError
  const checkout = useCheckoutMutation()
  const hold = useHoldMutation()
  const canDiscount = can('sales.discount')
  const canOverride = can('sales.price_override')
  // POS1a: an open-price item being added, or a line whose price changes.
  const [priceTarget, setPriceTarget] = useState<PriceTarget | null>(null)
  // POS1a: an approval / price / coupon refusal from checkout, shown until the cart changes.
  const [checkoutProblem, setCheckoutProblem] = useState<{ error: Error; cart: string } | null>(null)
  const problem = checkoutProblem && checkoutProblem.cart === JSON.stringify(cartInput) ? checkoutProblem.error : price.isError && cartInput ? price.error : null

  // POS1a: lock the till after 5 minutes without input (only with a PIN to unlock it again).
  const lockTill = useTillLockStore((s) => s.lock)
  const pinSet = hasTillPin(me)
  // POS1c: an exchange in flight counts as busy too.
  const exchangePending = useExchangePending()
  useIdleTimer(() => lockTill(me.user.id), AUTO_LOCK_MS, pinSet && !checkout.isPending && !exchangePending)

  // Checkout needs the cashier's open register session in this branch.
  const canOperate = can('cash_registers.operate')
  const session = useCurrentSessionQuery(canOperate)
  const sessionReady = !!session.data && session.data.branch?.id === branchId

  // Loyalty points as a payment method for the selected customer.
  const loyaltySettings = useLoyaltySettingsQuery()
  const layawaySettings = useLayawaySettingsQuery()
  const layawayOn = layawaySettings.data?.is_enabled === true
  const loyaltyOn = loyaltySettings.data?.is_enabled === true
  const customerId = priced?.customer?.id
  const points = useLoyaltyBalancesQuery(customerId ? [customerId] : [], loyaltyOn && paying)
  const loyalty: LoyaltyTender | null = loyaltyOn && customerId && points.data?.[customerId] !== undefined && loyaltySettings.data
    ? { points: points.data[customerId] ?? 0, pointValue: loyaltySettings.data.point_value, minRedeemPoints: loyaltySettings.data.min_redeem_points }
    : null

  // POS1b: the selected customer's store credit (cart line, payment tender, advance).
  const queryClient = useQueryClient()
  const canSeeCredit = can('store_credit.view')
  const credit = useStoreCreditQuery(cart.customer?.id, canSeeCredit)
  const creditBalance = credit.data && cart.customer ? credit.data.balance : null
  const storeCredit: StoreCreditTender | null = priced?.customer && canSeeCredit ? { balance: priced.customer.id === cart.customer?.id ? creditBalance : null } : null

  /** `quantity`: units added, e.g. a scanned carton's 24 (ST2c). */
  const addItem = (item: PosItem, quantity = '1') => {
    if (!item.sellable) {
      toast.error(t('pos.notForSale', { name: item.product_name }))
      return
    }
    if (item.open_price) {
      setPriceTarget({ kind: 'add', item, quantity })
      return
    }
    apply((c) => cartOps.addItem(c, item, null, quantity))
  }

  /** PT1: false (and says why) when the typed quantity cannot go in, e.g. "0*" or 3 serial-numbered units at once. */
  const timesFit = (item: PosItem | null) => {
    if (badTimes) {
      toast.error(t('pos.times.bad', { max: String(MAX_TIMES) }))
      return false
    }
    if (item && times && times > 1 && item.track_serials) {
      toast.error(t('pos.times.serials', { name: itemLabel(item) }))
      return false
    }
    return true
  }

  /** A tile: with a typed quantity it goes in that many times, and the quantity is used up. */
  const pick = (item: PosItem) => {
    if (!timesFit(item)) return
    addItem(item, times ? String(times) : '1')
    if (times) setSearch('')
  }

  const scan = async (e: React.FormEvent) => {
    e.preventDefault()
    const code = searchText
    if (!code || !cart.storeId || !timesFit(null)) return
    setScanning(true)
    try {
      const item = await lookupCode(cart.storeId, code)
      if (!timesFit(item)) return
      // ST2c: a pack barcode (carton, box) adds all its units; the server prices them.
      const units = item.scan_units && compareDecimal(item.scan_units, '1') > 0 ? trimDecimal(item.scan_units) : null
      const quantity = times ? timesUnits(units ?? '1', times) : units ?? '1'
      addItem(item, quantity)
      if (units && item.sellable && !item.open_price) toast.success(`${item.pack_name ?? t('pos.pack')} (${quantity}) · ${itemLabel(item)}`)
      setSearch('')
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        toast.error(t('pos.scan.notFound', { code }))
      } else {
        toast.error(error instanceof Error ? errorMessage(error) : t('pos.scan.failed'))
      }
    } finally {
      setScanning(false)
    }
  }

  const startLayaway = () => {
    if (cart.exchange) {
      toast.error(t('layaways.till.exchange'))
      return
    }
    if (!cart.customer) {
      toast.error(t('layaways.till.needCustomer'))
      setCustomerOpen(true)
      return
    }
    if (!cartInput || !priced || !pricingCurrent) {
      toast.error(!cartInput ? (cart.lines.length === 0 ? t('pos.cart.empty') : t('pos.cart.fixQuantities')) : price.isError ? t('pos.pay.fixProblem') : t('pos.pay.stillPricing'))
      return
    }
    setLayingAway(true)
  }

  const holdCart = () => {
    if (cart.exchange) {
      toast.error(t('pos.hold.exchange'))
      return
    }
    if (!cartInput) {
      toast.error(cart.lines.length === 0 ? t('pos.cart.empty') : t('pos.cart.fixQuantities'))
      return
    }
    hold.mutate({ ...cartInput, label: cart.customer?.name ?? null }, {
      onSuccess: () => {
        toast.success(t('pos.hold.done'))
        apply((c) => cartOps.empty(c.storeId))
      },
      onError: (e) => toast.error(errorMessage(e)),
    })
  }

  const resume = async (held: HeldSale) => {
    if (cart.lines.length > 0) throw new Error(t('pos.resume.finishFirst'))
    if (cart.exchange) throw new Error(t('pos.resume.exchangeFirst'))
    const storeId = held.store_id
    let info = new Map<string, LineInfo>()
    try {
      const repriced = await api.post<PricedCart>('/pos/price', { store_id: storeId, ...held.cart }).then((r) => r.data)
      info = new Map(repriced.lines.map((l) => [l.variant_id, {
        label: l.variant_name ? `${l.product_name} — ${l.variant_name}` : l.product_name,
        sku: l.sku,
        unit_code: l.unit_code,
        allow_decimal: l.allow_decimal,
        track_serials: l.track_serials,
        price: l.list_price ?? l.unit_price,
        open_price: l.open_price ?? false,
      }]))
    } catch {
      // The cart is restored anyway; the cart panel shows the pricing problem.
    }
    apply(() => cartOps.fromHeld(held, storeId, info))
    toast.success(t('pos.resume.done'))
  }

  const openPayment = () => {
    if (!cartInput) {
      toast.error(cart.lines.length === 0 ? t('pos.cart.empty') : t('pos.cart.fixQuantities'))
      return
    }
    if (!pricingCurrent || !priced) {
      toast.error(price.isError ? t('pos.pay.fixProblem') : t('pos.pay.stillPricing'))
      return
    }
    if (!sessionReady) {
      toast.error(t('pos.pay.openSession'))
      if (canOperate && !session.data) setOpeningRegister(true)
      return
    }
    // CT1: an old debt is often paid just before, at another till or in another tab; the window then shows the new terms.
    const credit = priced.customer?.credit
    if (credit && (!isZeroDecimal(credit.overdue ?? '0') || compareDecimal(priced.total, credit.available) > 0)) void price.refetch()
    checkout.reset()
    setPaying(true)
  }

  const complete = (payments: { method: PaymentMethod; amount: string; reference: string | null }[], credit: CreditPass) => {
    if (!cartInput) return
    const sale = { ...cartInput, payments, held_sale_id: cart.heldSaleId }
    // POS1b: the fingerprint is kept with the cart (localStorage), so a gift card code is only hashed into it.
    const fingerprint = JSON.stringify({ ...sale, payments: payments.map((p) => (p.method === 'gift_card' && p.reference ? { ...p, reference: codeFingerprint(p.reference) } : p)) })
    // The same sale after a lost answer (e.g. a timeout) may have gone through: it goes out again with its key and, CT1,
    // with what was said about its due then, whatever the customer's terms look like by now, so it cannot sell twice.
    const attempt = cart.pendingCheckout?.fingerprint === fingerprint ? cart.pendingCheckout : { fingerprint, key: crypto.randomUUID(), credit }
    apply((c) => ({ ...c, pendingCheckout: attempt }))

    checkout.mutate({ input: { ...sale, ...attempt.credit }, idempotencyKey: attempt.key }, {
      onSuccess: (sale) => {
        setPaying(false)
        setCompleted(sale)
        apply((c) => cartOps.empty(c.storeId))
      },
      onError: (error) => {
        if (error instanceof ApiError && error.code === 'CASH_SESSION_REQUIRED') {
          setPaying(false)
          void session.refetch()
        }
        const retryable = !(error instanceof ApiError) || error.status === 0 || error.status >= 500 || error.code === 'IDEMPOTENCY_REQUEST_IN_PROGRESS'
        if (!retryable) apply((c) => ({ ...c, pendingCheckout: null }))
        // CT1: the payment window stays open; it asks for a new approval, or shows the customer's terms as they are now.
        if (isCreditApprovalProblem(error)) {
          apply((c) => ({ ...c, creditApproval: null }))
          // The due may have grown since (a price went up): the manager must be asked for the amount it is now.
          void price.refetch()
          toast.error(errorMessage(error))
          return
        }
        if (isCreditTermsProblem(error)) void price.refetch()
        // POS1a: approvals, prices and the coupon are sorted out in the cart (manager approval, price, remove coupon).
        if (isTillProblem(error)) {
          setPaying(false)
          setCheckoutProblem({ error, cart: JSON.stringify(cartInput) })
        }
        // POS1b: store credit / gift card refusals show at their tender in the payment dialog.
        if (tenderProblem(error)) {
          if (cart.customer) void queryClient.invalidateQueries({ queryKey: storeCreditKey(cart.customer.id) })
          return
        }
        toast.error(retryable ? t('pos.pay.retrySafely', { message: errorMessage(error) }) : errorMessage(error))
      },
    })
  }

  // Keyboard shortcuts. UX-PS-01: they act on the bare terminal only, never behind an open window
  // (payment, receipt, a sheet or a picker): F8 while paying would otherwise hold the sale.
  const onShortcut = useEffectEvent((e: KeyboardEvent) => {
    if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return
    if (e.key === 'F2') { e.preventDefault(); searchRef.current?.focus() }
    if (e.key === 'F4') { e.preventDefault(); setCustomerOpen(true) }
    if (e.key === 'F8') { e.preventDefault(); holdCart() }
    if (e.key === 'F9') { e.preventDefault(); openPayment() }
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => onShortcut(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const itemCount = cart.lines.length

  return (
    <ManagerApprovalProvider storeId={cart.storeId}>
    <div className={cn('flex flex-col gap-3 lg:h-[calc(100svh-var(--topbar-height)-3rem)] lg:flex-row', itemCount > 0 && 'max-lg:pb-20')}>
      <h1 className="sr-only">{t('pos.title')}</h1>
      <section className="@container/till flex min-h-0 flex-1 flex-col gap-3" aria-label={t('pos.products')}>
        {canOperate ? (
          <RegisterSessionBar
            session={session.data}
            loading={session.isPending}
            branchId={branchId}
            branchName={me.branches.find((b) => b.id === branchId)?.name}
            openRequested={openingRegister}
            onOpenRequestedChange={setOpeningRegister}
          />
        ) : (
          <p role="status" className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
            {t('pos.noOperate')}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-48">
            <StoreSelect value={cart.storeId} onChange={(storeId) => apply((c) => ({ ...c, storeId }))} branchIds={branchId ? [branchId] : null} aria-label={t('pos.sellingFrom')} />
          </div>
          <CustomerPicker value={cart.customer} onChange={(customer) => apply((c) => ({ ...c, customer, invoiceDiscount: undefined }))} open={customerOpen} onOpenChange={setCustomerOpen} />
          <SalespersonPicker storeId={cart.storeId} value={cart.soldBy ?? null} onChange={(soldBy) => apply((c) => ({ ...c, soldBy }))} />
          <div className="ml-auto flex flex-wrap gap-2">
            <Button type="button" variant="outline" title={t('pos.heldSales')} onClick={() => setHeldOpen(true)}>
              <PauseIcon data-icon="inline-start" /> <span className={TOOL_LABEL}>{t('pos.heldSales')}</span>
            </Button>
            <Button type="button" variant="outline" title={t('pos.recent')} onClick={() => setRecentOpen(true)}>
              <HistoryIcon data-icon="inline-start" /> <span className={TOOL_LABEL}>{t('pos.recent')}</span>
            </Button>
            {can('returns.create') && can('sales.view') && (
              <Button
                type="button"
                variant="outline"
                disabled={!!cart.exchange || !!cart.heldSaleId}
                title={cart.exchange ? t('pos.exchange.inProgress') : cart.heldSaleId ? t('pos.exchange.finishHeld') : t('pos.exchange.hint')}
                onClick={() => setStartingExchange(true)}
              >
                <ArrowLeftRightIcon data-icon="inline-start" /> <span className={TOOL_LABEL}>{t('pos.exchange')}</span>
              </Button>
            )}
            <StoredValueMenu
              customer={cart.customer}
              creditBalance={creditBalance}
              till={{
                storeId: cart.storeId,
                organization: me.organization?.name ?? null,
                branch: me.branches.find((b) => b.id === branchId)?.name ?? null,
                cashier: me.user.name,
                currency: me.organization?.base_currency ?? 'BDT',
                cashReady: sessionReady,
              }}
            />
            <TillMenu storeId={cart.storeId} sessionReady={sessionReady} shop={me.organization?.name ?? null} />
            <Button
              type="button"
              variant="outline"
              disabled={checkout.isPending}
              title={pinSet ? t('pos.lock.auto') : t('pos.lock.noPin')}
              onClick={() => lockTill(me.user.id)}
            >
              <LockIcon data-icon="inline-start" /> <span className={TOOL_LABEL}>{t('pos.lock')}</span>
            </Button>
            {/* PT1: the admin menu out of the way while selling (wider screens; phones have no sidebar). */}
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="max-md:hidden"
              aria-pressed={fullScreen}
              aria-label={t(fullScreen ? 'pos.fullScreen.off' : 'pos.fullScreen.on')}
              title={t(fullScreen ? 'pos.fullScreen.off' : 'pos.fullScreen.on')}
              onClick={() => setFullScreen(!fullScreen)}
            >
              {fullScreen ? <Minimize2Icon /> : <Maximize2Icon />}
            </Button>
          </div>
        </div>
        <form onSubmit={scan} className="relative">
          <ScanBarcodeIcon className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            ref={searchRef}
            autoFocus
            aria-label={t('pos.search.label')}
            placeholder={t('pos.search.placeholder')}
            className="h-11 pl-10 text-base"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1) }}
            onKeyDown={(e) => { if (e.key === 'Escape') setSearch('') }}
          />
          {scanning && <Loader2Icon className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin" aria-label={t('pos.search.lookingUp')} />}
          {!scanning && (times || badTimes) && (
            <Badge variant={badTimes ? 'destructive' : 'secondary'} className="absolute top-1/2 right-3 -translate-y-1/2 font-mono" data-testid="pos-times">
              {badTimes ? t('pos.times.badShort', { max: String(MAX_TIMES) }) : t('pos.times.badge', { count: String(times) })}
            </Badge>
          )}
        </form>
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1"><CategoryBar value={category} onChange={(id) => { setCategory(id); setPage(1) }} /></div>
          {/* PT1: products without their pictures, about three times as many on screen. */}
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="shrink-0"
            aria-pressed={compact}
            aria-label={t(compact ? 'pos.compact.off' : 'pos.compact.on')}
            title={t(compact ? 'pos.compact.off' : 'pos.compact.on')}
            onClick={() => setCompact(!compact)}
          >
            {compact ? <ImageIcon /> : <ImageOffIcon />}
          </Button>
        </div>
        <ProductGrid storeId={cart.storeId} categoryId={category} search={debouncedSearch} page={page} compact={compact} onPageChange={setPage} onPick={pick} />
      </section>

      <aside ref={cartRef} className="flex min-h-[28rem] w-full scroll-mt-20 flex-col rounded-lg border bg-card lg:w-[26rem]" aria-label={t('pos.currentSale')}>
        <div className="flex items-center justify-between border-b px-3 py-2">
          <div className="flex items-center gap-2 font-medium">
            <ShoppingCartIcon className="size-4" aria-hidden /> {t('pos.currentSale')}
            {itemCount > 0 && <Badge variant="secondary">{itemCount}</Badge>}
            {cart.heldSaleId && <Badge variant="outline">{t('pos.resumed')}</Badge>}
          </div>
          <Button type="button" variant="ghost" size="sm" disabled={itemCount === 0} onClick={() => setClearing(true)}>
            <Trash2Icon data-icon="inline-start" /> {t('pos.clear')}
          </Button>
        </div>

        {cart.exchange && <ExchangeBanner draft={cart.exchange} priced={pricingCurrent ? priced : undefined} onCancel={() => { apply(withoutExchange); toast.success(t('pos.exchange.cancelled')) }} />}
        <CartLines cart={cart} priced={priced} canDiscount={canDiscount} apply={apply} onChangePrice={(key) => setPriceTarget({ kind: 'line', key })} />

        <div className="flex flex-col gap-3 border-t p-3">
          {problem && <PricingProblem error={problem} cart={cart} apply={apply} onEnterPrice={(key) => setPriceTarget({ kind: 'line', key })} />}
          {itemCount > 0 && (
            <CouponField
              code={cart.couponCode ?? null}
              coupon={priced?.coupon}
              onApply={(couponCode) => apply((c) => ({ ...c, couponCode }))}
              onRemove={() => apply((c) => ({ ...c, couponCode: null }))}
            />
          )}
          {priced?.customer && (
            <p className="text-xs text-muted-foreground">
              {t('pos.customer.owes', { name: priced.customer.name, amount: money(priced.customer.credit.outstanding, priced.currency) })}
              {!isZeroDecimal(priced.customer.credit.credit_limit) && ` · ${t('pos.customer.creditAvailable', { amount: money(priced.customer.credit.available) })}`}
              {priced.customer.credit.held && !isZeroDecimal(priced.customer.credit.held) && <span data-testid="cart-credit-held"> · {t('pos.customer.creditHeld', { amount: money(priced.customer.credit.held) })}</span>}
              {priced.customer.credit.overdue && !isZeroDecimal(priced.customer.credit.overdue) && (
                <span className="font-medium text-destructive" data-testid="cart-overdue"> · {t('pos.customer.overdue', { amount: money(priced.customer.credit.overdue), date: priced.customer.credit.pay_by ? date(priced.customer.credit.pay_by) : '' })}</span>
              )}
              {!isZeroDecimal(priced.customer.group_discount_percent) && ` · ${t('pos.customer.group', { percent: trimDecimal(priced.customer.group_discount_percent) })}`}
              {creditBalance !== null && !isZeroDecimal(creditBalance) && <span data-testid="cart-store-credit"> · {t('pos.customer.storeCredit', { amount: money(creditBalance, priced.currency) })}</span>}
            </p>
          )}
          {!priced?.customer && cart.customer && creditBalance !== null && !isZeroDecimal(creditBalance) && (
            <p className="text-xs text-muted-foreground" data-testid="cart-store-credit">{t('pos.customer.storeCreditOf', { name: cart.customer.name, amount: money(creditBalance) })}</p>
          )}
          {/* Not during an exchange: what the returned items are worth depends on the due, and it is already worked out. */}
          {cart.customer && !cart.exchange && (
            <CollectDue
              key={cart.customer.id}
              customer={cart.customer}
              priced={priced?.customer?.id === cart.customer.id ? priced.customer.credit.outstanding : null}
              currency={me.organization?.base_currency}
              onClosed={() => searchRef.current?.focus()}
            />
          )}
          {priced ? (
            <CartTotals priced={priced} cart={cart} canDiscount={canDiscount} apply={apply} />
          ) : (
            <div className="flex items-center justify-between text-lg font-semibold">
              {t('pos.total')} <span className="font-mono">{cartInput && price.isFetching ? <Loader2Icon className="size-4 animate-spin" aria-label={t('pos.pricing')} /> : '—'}</span>
            </div>
          )}
          <div className={layawayOn ? 'grid grid-cols-[auto_auto_1fr] gap-2' : 'grid grid-cols-[auto_1fr] gap-2'}>
            <Button type="button" variant="outline" size="lg" disabled={itemCount === 0 || hold.isPending || !!cart.exchange} onClick={holdCart}>
              <PauseIcon data-icon="inline-start" /> {t('pos.holdButton')} <kbd className="ml-1 text-xs opacity-70">F8</kbd>
            </Button>
            {layawayOn && (
              <Button type="button" variant="outline" size="lg" disabled={itemCount === 0 || !!cart.exchange} title={cart.customer ? undefined : t('layaways.till.needCustomer')} onClick={startLayaway}>
                <PackageCheckIcon data-icon="inline-start" /> {t('layaways.till.button')}
              </Button>
            )}
            <Button type="button" size="lg" disabled={itemCount === 0} onClick={openPayment}>
              {cart.exchange ? <ExchangePayLabel value={cart.exchange.value} priced={priced} /> : <>{priced ? t('pos.payButton', { amount: money(priced.total, priced.currency) }) : t('pos.payButtonShort')}</>} <kbd className="ml-1 text-xs opacity-70">F9</kbd>
            </Button>
          </div>
        </div>
      </aside>

      {/* PT1: on a phone or tablet the cart sits below the products; its size and Pay stay at hand. */}
      {itemCount > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 flex items-center gap-2 border-t bg-background/95 p-2 backdrop-blur lg:hidden" data-testid="pos-pay-bar">
          <Button type="button" variant="outline" size="lg" className="min-w-0 flex-1 justify-start" onClick={() => cartRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })}>
            <ShoppingCartIcon data-icon="inline-start" /> <span className="truncate">{t('pos.payBar.items', { count: itemCount })}</span>
          </Button>
          <Button type="button" size="lg" onClick={openPayment}>
            {cart.exchange ? <ExchangePayLabel value={cart.exchange.value} priced={priced} /> : priced ? t('pos.payButton', { amount: money(priced.total, priced.currency) }) : t('pos.payButtonShort')}
          </Button>
        </div>
      )}

      {layingAway && cartInput && priced && cart.customer && layawaySettings.data && (
        <LayawayDialog
          cartInput={cartInput}
          priced={priced}
          customer={cart.customer}
          settings={layawaySettings.data}
          cashReady={sessionReady}
          onClose={() => setLayingAway(false)}
          onDone={(layaway) => {
            setLayingAway(false)
            toast.success(t('layaways.till.done', { number: layaway.number, balance: money(layaway.balance, priced.currency), date: date(layaway.due_date) }))
            apply((c) => cartOps.empty(c.storeId))
          }}
        />
      )}

      <ExchangeCheckout
        open={paying && !!cart.exchange}
        onOpenChange={setPaying}
        cart={cart}
        apply={apply}
        cartInput={cartInput}
        priced={priced}
        canCredit={can('sales.credit')}
        canOverrideCredit={can('sales.credit_override')}
        loyalty={loyalty}
        storeCredit={storeCredit}
        onTillProblem={(error) => setCheckoutProblem({ error, cart: JSON.stringify(cartInput) })}
        onSessionLost={() => void session.refetch()}
        onFinished={() => searchRef.current?.focus()}
      />
      {startingExchange && (
        <ExchangeDialog
          branchId={branchId}
          onClose={() => setStartingExchange(false)}
          onStart={(draft) => {
            apply((c) => withExchange(c, draft))
            setStartingExchange(false)
            toast.success(t('pos.exchange.started', { number: draft.invoice.number }))
            searchRef.current?.focus()
          }}
        />
      )}
      {paying && priced && !cart.exchange && (
        <PaymentDialog
          open={paying}
          onOpenChange={(o) => { if (!checkout.isPending) setPaying(o) }}
          priced={priced}
          canCredit={can('sales.credit')}
          canOverrideCredit={can('sales.credit_override')}
          creditApproval={cart.creditApproval}
          onCreditApproval={(creditApproval) => apply((c) => ({ ...c, creditApproval }))}
          loyalty={loyalty}
          storeCredit={storeCredit}
          checkoutError={checkout.error}
          pending={checkout.isPending}
          onSubmit={complete}
        />
      )}
      <TillReceiptDialog
        sale={completed}
        fresh
        open={completed !== null}
        onOpenChange={(o) => { if (!o) { setCompleted(null); searchRef.current?.focus() } }}
        title={completed ? t('pos.completed.title', { number: completed.number }) : t('pos.completed.titleShort')}
        description={completed && (
          isZeroDecimal(completed.due_total)
            ? <span className="text-base">{t('pos.completed.change')} <b className="font-mono">{money(completed.change_total, completed.currency)}</b></span>
            : <span className="text-base">{t('pos.completed.due')} <b className="font-mono">{money(completed.due_total, completed.currency)}</b>{completed.due_date && ` · ${t('pos.completed.payBy', { date: date(completed.due_date) })}`}</span>
        )}
        closeLabel={t('pos.completed.newSale')}
      />
      <HeldSalesSheet open={heldOpen} onOpenChange={setHeldOpen} storeId={cart.storeId} onResume={resume} />
      <RecentSalesSheet open={recentOpen} onOpenChange={setRecentOpen} />
      <ConfirmDialog
        open={clearing}
        onOpenChange={setClearing}
        title={t('pos.clear.title')}
        description={t('pos.clear.description')}
        confirmLabel={t('pos.clear.confirm')}
        destructive
        onConfirm={() => { apply((c) => (c.exchange ? { ...cartOps.empty(c.storeId), customer: c.customer, exchange: c.exchange } : cartOps.empty(c.storeId))); setClearing(false) }}
      />
      {priceTarget && <PriceFlow target={priceTarget} cart={cart} apply={apply} canOverride={canOverride} onClose={() => setPriceTarget(null)} />}
    </div>
    </ManagerApprovalProvider>
  )
}
