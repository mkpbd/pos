import { useRef, useState, type RefObject } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { ArrowLeftIcon, InfoIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField, RequiredStar } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { useAuth, useCan, useHasAllBranches } from '@/features/auth/use-auth'
import {
  PROMOTION_SCOPES,
  PROMOTION_TYPES,
  useDeletePromotionMutation,
  usePromotionQuery,
  useSavePromotionMutation,
  type Promotion,
  type PromotionScope,
  type PromotionTrigger,
  type PromotionType,
} from '@/features/promotions/api'
import { ChannelsField } from '@/features/promotions/components/channels-field'
import { CouponsPanel } from '@/features/promotions/components/coupons-panel'
import { RedemptionsPanel } from '@/features/promotions/components/redemptions-panel'
import { ReportPanel } from '@/features/promotions/components/report-panel'
import { TargetPicker } from '@/features/promotions/components/target-picker'
import {
  applicationRule,
  countdownAllowed,
  isInUse,
  isProductScope,
  offerLabel,
  PROMOTION_DESCRIPTION_MAX,
  PROMOTION_NAME_MAX,
  promotionErrorMap,
  SCOPE_LABELS,
  stateBadge,
  toDraft,
  toInput,
  TYPE_LABELS,
  validateDraft,
  type PromotionDraft,
} from '@/features/promotions/promotions'
import { BanglaTranslations } from '@/features/translations/components/bangla-translations'
import { bnErrors } from '@/features/translations/translations'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { useBackTo } from '@/lib/use-url-filters'

type Errors = Record<string, string>

/** Error keys the form shows next to a field; anything else is listed above the form. */
const SHOWN = new Set(['name', 'description', 'type', 'value', 'scope', 'target_ids', 'min_subtotal', 'max_discount', 'trigger', 'starts_at', 'ends_at', 'show_countdown', 'usage_limit', 'usage_limit_per_customer', 'channels', 'form'])

const TABS = ['details', 'coupons', 'redemptions', 'report'] as const
type Tab = (typeof TABS)[number]

function DetailsForm({ promotion, readOnly, tillLocked, leavingRef, onSaved }: { promotion?: Promotion; readOnly: boolean; tillLocked: boolean; leavingRef: RefObject<boolean>; onSaved: (saved: Promotion) => void }) {
  const me = useAuth()
  const t = useT()
  const timeZone = me.organization?.timezone
  const currency = me.organization?.base_currency ?? ''
  const save = useSavePromotionMutation()
  const [draft, setDraft] = useState<PromotionDraft>(() => toDraft(promotion, timeZone))
  // UX-MK-01: the saved form, to tell unsaved edits (guarded on leaving) from what is stored.
  const [savedKey, setSavedKey] = useState(() => JSON.stringify(draft))
  const dirty = !readOnly && JSON.stringify(draft) !== savedKey
  const [errors, setErrors] = useState<Errors>({})
  const set = (patch: Partial<PromotionDraft>) =>
    setDraft((d) => {
      const next = { ...d, ...patch }
      if (next.type === 'free_shipping' && next.scope !== 'order') Object.assign(next, { scope: 'order', targets: [] })
      // POS1a: no shipping at the till.
      if (next.type === 'free_shipping' && next.channels.includes('till')) next.channels = ['online']
      if (!countdownAllowed(next)) next.showCountdown = false
      return next
    })

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (readOnly || save.isPending) return
    const local = validateDraft(draft)
    if (Object.keys(local).length > 0) {
      setErrors(local)
      toast.error(t('common.form.fixFields'))
      return
    }
    setErrors({})
    save.mutate(
      { id: promotion?.id, input: toInput(draft, timeZone, promotion?.translations) },
      {
        onSuccess: (saved) => {
          const next = toDraft(saved, timeZone)
          setDraft(next)
          setSavedKey(JSON.stringify(next))
          // A new promotion moves to its own page: that is not leaving with unsaved edits.
          if (!promotion) leavingRef.current = true
          onSaved(saved)
        },
        onError: (error) => {
          const map = promotionErrorMap(error)
          setErrors(map)
          toast.error(map.form ?? t('common.form.fixFields'))
        },
      },
    )
  }

  const productScope = isProductScope(draft.scope)
  const allowed = countdownAllowed(draft)
  const other = Object.entries(errors).filter(([key]) => !SHOWN.has(key) && !key.startsWith('translations.'))

  return (
    <form id="promotion-form" noValidate onSubmit={submit}>
      <UnsavedGuard when={dirty} leavingRef={leavingRef} />
      <fieldset disabled={readOnly || save.isPending} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <legend className="sr-only">{t('promotions.editor.details')}</legend>
        <div className="flex flex-col gap-6">
          {!readOnly && <p className="-mb-2 text-sm text-muted-foreground">{t('common.requiredNote')}</p>}
          {(errors.form || other.length > 0) && (
            <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
              {errors.form && <p>{errors.form}</p>}
              {other.map(([key, message]) => <p key={key}>{message}</p>)}
            </div>
          )}
          <Card>
            <CardHeader>
              <CardTitle>{t('promotions.editor.offer')}</CardTitle>
              <CardDescription>{t('promotions.editor.offerHint')}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <FormField label={t('promotions.editor.name')} error={errors.name} hint={t('promotions.editor.nameHint')} required={!readOnly}>
                <Input maxLength={PROMOTION_NAME_MAX} value={draft.name} onChange={(e) => set({ name: e.target.value })} />
              </FormField>
              <FormField label={t('promotions.editor.description')} error={errors.description} hint={t('promotions.editor.descriptionHint', { length: String(draft.description.length), max: String(PROMOTION_DESCRIPTION_MAX) })}>
                <Textarea maxLength={PROMOTION_DESCRIPTION_MAX} rows={2} value={draft.description} onChange={(e) => set({ description: e.target.value })} />
              </FormField>
              <BanglaTranslations
                fields={[
                  { name: 'name', label: t('promotions.editor.name'), base: draft.name, max: PROMOTION_NAME_MAX },
                  { name: 'description', label: t('promotions.editor.description'), base: draft.description, kind: 'textarea', max: PROMOTION_DESCRIPTION_MAX },
                ]}
                value={draft.bn}
                onChange={(bn) => set({ bn })}
                errors={bnErrors(errors)}
                disabled={readOnly}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label={t('promotions.editor.type')} error={errors.type}>
                  <Select value={draft.type} onValueChange={(v) => set({ type: v as PromotionType })}>
                    <SelectTrigger className="w-full" aria-label={t('promotions.editor.type')}><SelectValue /></SelectTrigger>
                    <SelectContent>{PROMOTION_TYPES.map((t) => <SelectItem key={t} value={t}>{TYPE_LABELS[t]}</SelectItem>)}</SelectContent>
                  </Select>
                </FormField>
                {draft.type !== 'free_shipping' && (
                  <FormField
                    label={draft.type === 'percent' ? t('promotions.editor.percentOff') : t('promotions.editor.amountOff', { currency })}
                    error={errors.value}
                    required={!readOnly}
                    hint={draft.type === 'percent' ? t('promotions.editor.percentHint') : productScope ? t('promotions.editor.perUnitHint') : t('promotions.editor.orderHint')}
                  >
                    <Input inputMode="decimal" value={draft.value} onChange={(e) => set({ value: e.target.value })} />
                  </FormField>
                )}
              </div>
              <FormField label={t('promotions.editor.appliesTo')} error={errors.scope} hint={draft.type === 'free_shipping' ? t('promotions.editor.freeShippingHint') : undefined}>
                <Select value={draft.scope} disabled={draft.type === 'free_shipping' || readOnly} onValueChange={(v) => set({ scope: v as PromotionScope, targets: [] })}>
                  <SelectTrigger className="w-full sm:w-72" aria-label={t('promotions.editor.appliesTo')}><SelectValue /></SelectTrigger>
                  <SelectContent>{PROMOTION_SCOPES.map((s) => <SelectItem key={s} value={s}>{SCOPE_LABELS[s]}</SelectItem>)}</SelectContent>
                </Select>
              </FormField>
              {draft.scope !== 'order' && (
                <TargetPicker key={draft.scope} scope={draft.scope} value={draft.targets} onChange={(targets) => set({ targets })} disabled={readOnly} error={errors.target_ids} />
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  label={t('promotions.editor.minSubtotal', { currency })}
                  error={errors.min_subtotal}
                  hint={productScope ? t('promotions.editor.minSubtotalItems') : t('promotions.editor.minSubtotalCart')}
                >
                  <Input inputMode="decimal" value={draft.minSubtotal} onChange={(e) => set({ minSubtotal: e.target.value })} />
                </FormField>
                {draft.type === 'percent' && (
                  <FormField label={t('promotions.editor.maxDiscount', { currency })} error={errors.max_discount} hint={t('promotions.editor.maxDiscountHint')}>
                    <Input inputMode="decimal" value={draft.maxDiscount} onChange={(e) => set({ maxDiscount: e.target.value })} />
                  </FormField>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-0.5">{t('promotions.editor.where')}{!readOnly && <RequiredStar />}</CardTitle>
            </CardHeader>
            <CardContent>
              <ChannelsField value={draft.channels} onChange={(channels) => set({ channels })} freeShipping={draft.type === 'free_shipping'} disabled={readOnly} tillLocked={tillLocked} error={errors.channels} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t('promotions.editor.how')}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <FormField
                label={t('promotions.editor.trigger')}
                error={errors.trigger}
                hint={draft.trigger === 'coupon' ? (promotion ? t('promotions.editor.couponHintSaved') : t('promotions.editor.couponHintNew')) : t('promotions.editor.automaticHint')}
              >
                <Select value={draft.trigger} onValueChange={(v) => set({ trigger: v as PromotionTrigger })}>
                  <SelectTrigger className="w-full" aria-label={t('promotions.editor.trigger')}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="automatic">{t('promotions.trigger.automatic')}</SelectItem>
                    <SelectItem value="coupon">{t('promotions.trigger.coupon')}</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              <div className="flex items-center gap-2">
                <Switch id="promotion-active" checked={draft.isActive} onCheckedChange={(isActive) => set({ isActive })} />
                <Label htmlFor="promotion-active">{t('promotions.editor.active')}</Label>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t('promotions.editor.schedule')}</CardTitle>
              <CardDescription>{t('promotions.editor.scheduleHint', { zone: timeZone ?? t('promotions.editor.localTime') })}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <FormField label={t('promotions.editor.starts')} error={errors.starts_at} hint={t('promotions.editor.startsHint')}>
                <Input type="datetime-local" value={draft.startsAt} onChange={(e) => set({ startsAt: e.target.value })} />
              </FormField>
              <FormField label={t('promotions.editor.ends')} error={errors.ends_at} hint={t('promotions.editor.endsHint')}>
                <Input type="datetime-local" value={draft.endsAt} onChange={(e) => set({ endsAt: e.target.value })} />
              </FormField>
              {allowed ? (
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <Switch id="promotion-countdown" checked={draft.showCountdown} onCheckedChange={(showCountdown) => set({ showCountdown })} />
                    <Label htmlFor="promotion-countdown">{t('promotions.editor.countdown')}</Label>
                  </div>
                  <p className="text-sm text-muted-foreground">{t('promotions.editor.countdownHint')}</p>
                  {errors.show_countdown && <p className="text-sm text-destructive">{errors.show_countdown}</p>}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground" data-testid="countdown-unavailable">
                  {t('promotions.editor.countdownUnavailable')}
                  {errors.show_countdown && <span className="block text-destructive">{errors.show_countdown}</span>}
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t('promotions.editor.limits')}</CardTitle>
              <CardDescription>{t('promotions.editor.limitsHint')}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <FormField label={t('promotions.editor.totalUses')} error={errors.usage_limit} hint={t('promotions.editor.noLimitHint')}>
                <Input inputMode="numeric" value={draft.usageLimit} onChange={(e) => set({ usageLimit: e.target.value })} />
              </FormField>
              <FormField label={t('promotions.editor.perCustomer')} error={errors.usage_limit_per_customer} hint={t('promotions.editor.perCustomerHint')}>
                <Input inputMode="numeric" value={draft.usageLimitPerCustomer} onChange={(e) => set({ usageLimitPerCustomer: e.target.value })} />
              </FormField>
            </CardContent>
          </Card>
        </div>
      </fieldset>
    </form>
  )
}

function DeleteAction({ promotion, leavingRef }: { promotion: Promotion; leavingRef: RefObject<boolean> }) {
  const navigate = useNavigate()
  const back = useBackTo('/promotions')
  const t = useT()
  const remove = useDeletePromotionMutation()
  const save = useSavePromotionMutation()
  const [step, setStep] = useState<'confirm' | 'in_use' | null>(null)

  return (
    <>
      <Button type="button" variant="ghost" className="text-destructive" onClick={() => setStep('confirm')}>
        <Trash2Icon data-icon="inline-start" /> {t('promotions.delete')}
      </Button>
      <ConfirmDialog
        open={step === 'confirm'}
        onOpenChange={(open) => !open && setStep(null)}
        title={t('promotions.delete.title')}
        description={t('promotions.delete.description')}
        confirmLabel={t('promotions.delete.confirm')}
        pending={remove.isPending}
        onConfirm={() =>
          remove.mutate(promotion.id, {
            onSuccess: () => {
              toast.success(t('promotions.deleted', { name: promotion.name }))
              leavingRef.current = true
              void navigate(back)
            },
            onError: (error) => {
              if (isInUse(error)) return setStep('in_use')
              setStep(null)
              toast.error(errorMessage(error))
            },
          })
        }
      />
      <ConfirmDialog
        open={step === 'in_use'}
        onOpenChange={(open) => !open && setStep(null)}
        title={t('promotions.inUse.title')}
        description={promotion.is_active ? t('promotions.inUse.deactivate') : t('promotions.inUse.inactive')}
        confirmLabel={promotion.is_active ? t('promotions.inUse.confirm') : t('common.close')}
        destructive={false}
        pending={save.isPending}
        onConfirm={() => {
          if (!promotion.is_active) return setStep(null)
          save.mutate(
            { id: promotion.id, input: { is_active: false } },
            {
              onSuccess: () => {
                toast.success(t('promotions.deactivated', { name: promotion.name }))
                setStep(null)
              },
              onError: (error) => toast.error(errorMessage(error)),
            },
          )
        }}
      />
    </>
  )
}

function PromotionView({ promotion }: { promotion?: Promotion }) {
  const me = useAuth()
  const can = useCan()
  const t = useT()
  const navigate = useNavigate()
  // MK-02: back to the filtered list the promotion was opened from (kept across tabs and after creating).
  const location = useLocation()
  const back = useBackTo('/promotions')
  // MK-01: a till promotion applies at every branch, so only someone acting for every branch changes it.
  const tillLocked = !useHasAllBranches()
  const lockedTill = tillLocked && !!promotion?.channels?.includes('till')
  const canManage = can('promotions.manage') && !lockedTill
  const [searchParams, setSearchParams] = useSearchParams()
  const requested = searchParams.get('tab') as Tab | null
  const hasCoupons = promotion?.trigger === 'coupon'
  const tab: Tab = promotion && requested && TABS.includes(requested) && (requested !== 'coupons' || hasCoupons) ? requested : 'details'
  const badge = promotion ? stateBadge(promotion.state) : null
  const leavingRef = useRef(false)
  const onSaved = (saved: Promotion) => {
    if (promotion) {
      toast.success(t('promotions.saved'))
      return
    }
    toast.success(saved.trigger === 'coupon' ? t('promotions.createdCoupon') : t('promotions.created'))
    void navigate(`/promotions/${saved.id}${saved.trigger === 'coupon' ? '?tab=coupons' : ''}`, { replace: true, state: { back } })
  }

  const form = <DetailsForm promotion={promotion} readOnly={!canManage} tillLocked={tillLocked} leavingRef={leavingRef} onSaved={onSaved} />

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={promotion ? promotion.name : t('promotions.new')}
        description={promotion ? `${offerLabel(promotion.type, promotion.value, me.organization?.base_currency)} · ${SCOPE_LABELS[promotion.scope] ?? promotion.scope}` : t('promotions.newDescription')}
        actions={
          <>
            {badge && <Badge variant={badge.variant}>{badge.label}</Badge>}
            <Button asChild variant="ghost">
              <Link to={back}><ArrowLeftIcon data-icon="inline-start" /> {t('promotions.all')}</Link>
            </Button>
            {promotion && canManage && tab === 'details' && <DeleteAction promotion={promotion} leavingRef={leavingRef} />}
            {canManage && tab === 'details' && (
              <Button type="submit" form="promotion-form">
                {promotion ? t('promotions.save') : t('promotions.create')}
              </Button>
            )}
          </>
        }
      />

      <p role="note" className="flex gap-2 rounded-md border bg-muted/40 p-3 text-sm">
        <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span>{applicationRule()}</span>
      </p>
      {lockedTill && can('promotions.manage') && (
        <p role="note" className="flex gap-2 rounded-md border bg-muted/40 p-3 text-sm">
          <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span>{t('promotions.tillLocked')}</span>
        </p>
      )}

      {promotion ? (
        <Tabs value={tab} onValueChange={(v) => setSearchParams(v === 'details' ? {} : { tab: v }, { replace: true, state: location.state })}>
          <TabsList>
            <TabsTrigger value="details">{t('promotions.tab.details')}</TabsTrigger>
            {hasCoupons && <TabsTrigger value="coupons">{t('promotions.tab.coupons', { count: String(promotion.coupon_count) })}</TabsTrigger>}
            <TabsTrigger value="redemptions">{t('promotions.tab.redemptions', { count: String(promotion.redemption_count) })}</TabsTrigger>
            <TabsTrigger value="report">{t('promotions.tab.report')}</TabsTrigger>
          </TabsList>
          {/* UX-MK-01: Details stays mounted (hidden) on the other tabs, so unsaved edits wait there. */}
          <TabsContent value="details" forceMount hidden={tab !== 'details'} className="pt-2">{form}</TabsContent>
          {hasCoupons && <TabsContent value="coupons" className="pt-2"><CouponsPanel promotion={promotion} canManage={canManage} /></TabsContent>}
          <TabsContent value="redemptions" className="pt-2"><RedemptionsPanel promotion={promotion} /></TabsContent>
          <TabsContent value="report" className="pt-2"><ReportPanel promotion={promotion} /></TabsContent>
        </Tabs>
      ) : (
        form
      )}
    </div>
  )
}

export function PromotionEditorPage() {
  const { promotionId } = useParams()
  const query = usePromotionQuery(promotionId)
  const t = useT()

  if (!promotionId) return <PromotionView />
  if (query.isPending) return <LoadingState label={t('promotions.loadingOne')} />
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  return <PromotionView key={query.data.id} promotion={query.data} />
}

