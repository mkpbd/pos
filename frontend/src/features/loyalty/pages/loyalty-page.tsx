import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { Loader2Icon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { PageFields, PageForm, PageItem, PagePart } from '@/components/common/page-part'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { MAX_TIERS, pointsValue, useLoyaltySettingsQuery, useSaveLoyaltySettingsMutation, type LoyaltySettings } from '@/features/loyalty/api'
import { useI18n } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'
import { fieldErrorMap } from '@/lib/forms'
import { isZeroDecimal, MONEY_PATTERN } from '@/lib/money'

type TierDraft = { name: string; min_points: string; bonus_percent: string }
type Draft = {
  is_enabled: boolean
  spend_amount: string
  points_per_spend: string
  point_value: string
  min_redeem_points: string
  expiry_months: string
  birthday_points: string
  tiers: TierDraft[]
}

const toDraft = (s: LoyaltySettings): Draft => ({
  is_enabled: s.is_enabled,
  spend_amount: s.spend_amount,
  points_per_spend: String(s.points_per_spend),
  point_value: s.point_value,
  min_redeem_points: String(s.min_redeem_points),
  expiry_months: s.expiry_months == null ? '' : String(s.expiry_months),
  birthday_points: String(s.birthday_points ?? 0),
  tiers: (s.tiers ?? []).map((t) => ({ name: t.name, min_points: String(t.min_points), bonus_percent: String(t.bonus_percent) })),
})

const WHOLE = /^\d{1,9}$/
const MONTHS = /^\d{1,3}$/
const PERCENT = /^\d{1,3}$/

const validMonths = (v: string) => v.trim() === '' || (MONTHS.test(v.trim()) && Number(v) >= 1 && Number(v) <= 120)
const validTierBonus = (v: string) => PERCENT.test(v.trim()) && Number(v) <= 500

export function LoyaltyPage() {
  const me = useAuth()
  const can = useCan()
  const { t, money } = useI18n()
  const currency = me.organization?.base_currency
  const canManage = can('loyalty.manage')
  const { data, error, isPending, refetch } = useLoyaltySettingsQuery()
  const save = useSaveLoyaltySettingsMutation()
  // Server values until the user edits; saving returns to them.
  const [edited, setEdited] = useState<Draft | null>(null)
  // UX-CL-05: the page has no navigation of its own after a save, so nothing has to pass the guard.
  const leavingRef = useRef(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  if (isPending) return <PagePart id="rules"><LoadingState rows={4} label={t('loyalty.loading')} /></PagePart>
  if (error) return <PagePart id="rules"><ErrorState error={error} onRetry={() => refetch()} /></PagePart>

  const draft = edited ?? toDraft(data)
  const set = (patch: Partial<Draft>) => setEdited({ ...draft, ...patch })
  const setTier = (index: number, patch: Partial<TierDraft>) => set({ tiers: draft.tiers.map((tier, i) => (i === index ? { ...tier, ...patch } : tier)) })
  const validSpend = MONEY_PATTERN.test(draft.spend_amount.trim()) && !isZeroDecimal(draft.spend_amount)
  const validValue = MONEY_PATTERN.test(draft.point_value.trim()) && !isZeroDecimal(draft.point_value)
  const validPoints = WHOLE.test(draft.points_per_spend.trim()) && draft.points_per_spend.trim() !== '0'
  const validMin = WHOLE.test(draft.min_redeem_points.trim())

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const local: Record<string, string> = {}
    if (!validSpend) local.spend_amount = t('loyalty.error.amount')
    if (!validPoints) local.points_per_spend = t('loyalty.error.points')
    if (!validValue) local.point_value = t('loyalty.error.amount')
    if (!validMin) local.min_redeem_points = t('loyalty.error.minimum')
    if (!validMonths(draft.expiry_months)) local.expiry_months = t('loyalty.error.months')
    if (!WHOLE.test(draft.birthday_points.trim())) local.birthday_points = t('loyalty.error.birthday')
    const names = new Set<string>()
    const points = new Set<string>()
    draft.tiers.forEach((tier, i) => {
      const name = tier.name.trim().toLowerCase()
      if (name === '' || names.has(name)) local[`tiers.${i}.name`] = t('loyalty.error.tierName')
      names.add(name)
      const min = tier.min_points.trim()
      if (!WHOLE.test(min) || points.has(min)) local[`tiers.${i}.min_points`] = t('loyalty.error.tierPoints')
      points.add(min)
      if (!validTierBonus(tier.bonus_percent)) local[`tiers.${i}.bonus_percent`] = t('loyalty.error.tierBonus')
    })
    if (Object.keys(local).length > 0) return setErrors(local)
    setErrors({})
    save.mutate({
      is_enabled: draft.is_enabled,
      spend_amount: draft.spend_amount.trim(),
      points_per_spend: Number(draft.points_per_spend.trim()),
      point_value: draft.point_value.trim(),
      min_redeem_points: Number(draft.min_redeem_points.trim()),
      expiry_months: draft.expiry_months.trim() === '' ? null : Number(draft.expiry_months.trim()),
      birthday_points: Number(draft.birthday_points.trim()),
      tiers: draft.tiers.map((tier) => ({ name: tier.name.trim(), min_points: Number(tier.min_points.trim()), bonus_percent: Number(tier.bonus_percent.trim()) })),
    }, {
      onSuccess: () => { setEdited(null); toast.success(t('loyalty.saved')) },
      onError: (err) => setErrors(fieldErrorMap(err)),
    })
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader title={t('loyalty.title')} description={t('loyalty.description')} />
      <PageForm errors={errors} onSubmit={submit} noValidate className="flex flex-col gap-6">
        <PagePart id="rules">
        <Card>
          <CardHead title={t('loyalty.rules')} />
          <PageFields as={CardContent} className="grid gap-4 sm:grid-cols-2">
            <PageItem id="is_enabled">
              {(words) => (
                <div className="flex items-center gap-2 sm:col-span-2">
                  <Switch id="loyalty-enabled" checked={draft.is_enabled} onCheckedChange={(v) => set({ is_enabled: v })} disabled={!canManage} />
                  <Label htmlFor="loyalty-enabled" className="font-normal">{words(t('loyalty.enabled'))}</Label>
                  {errors.is_enabled && <p role="alert" className="text-sm text-destructive">{errors.is_enabled}</p>}
                </div>
              )}
            </PageItem>
            <FormField name="spend_amount" label={t('loyalty.spend', { currency: currency ?? '' })} error={errors.spend_amount}>
              <Input inputMode="decimal" className="font-mono" disabled={!canManage} value={draft.spend_amount} onChange={(e) => set({ spend_amount: e.target.value })} />
            </FormField>
            <FormField name="points_per_spend" label={t('loyalty.earns')} error={errors.points_per_spend}>
              <Input inputMode="numeric" className="font-mono" disabled={!canManage} value={draft.points_per_spend} onChange={(e) => set({ points_per_spend: e.target.value })} />
            </FormField>
            <FormField name="point_value" label={t('loyalty.pointValue', { currency: currency ?? '' })} error={errors.point_value}>
              <Input inputMode="decimal" className="font-mono" disabled={!canManage} value={draft.point_value} onChange={(e) => set({ point_value: e.target.value })} />
            </FormField>
            <FormField name="min_redeem_points" label={t('loyalty.minRedeem')} error={errors.min_redeem_points}>
              <Input inputMode="numeric" className="font-mono" disabled={!canManage} value={draft.min_redeem_points} onChange={(e) => set({ min_redeem_points: e.target.value })} />
            </FormField>
            {validSpend && validPoints && validValue && (
              <PageItem id="example">
                <p className="text-sm text-muted-foreground sm:col-span-2" data-testid="loyalty-example">
                  {t('loyalty.example', { spend: money(draft.spend_amount, currency), points: draft.points_per_spend.trim(), worth: money(pointsValue(Number(draft.points_per_spend.trim()), draft.point_value.trim()), currency) })}{' '}
                  {t('loyalty.exampleRule')}
                </p>
              </PageItem>
            )}
            <FormField name="expiry_months" label={t('loyalty.expiry')} error={errors.expiry_months} hint={t('loyalty.expiryHint')}>
              <Input inputMode="numeric" className="font-mono" disabled={!canManage} placeholder={t('loyalty.expiryNever')} value={draft.expiry_months} onChange={(e) => set({ expiry_months: e.target.value })} />
            </FormField>
            <FormField name="birthday_points" label={t('loyalty.birthday')} error={errors.birthday_points} hint={t('loyalty.birthdayHint')}>
              <Input inputMode="numeric" className="font-mono" disabled={!canManage} value={draft.birthday_points} onChange={(e) => set({ birthday_points: e.target.value })} />
            </FormField>
          </PageFields>
        </Card>
        </PagePart>
        <PagePart id="tiers">
        <Card>
          <CardHead title={t('loyalty.tiers')} description={t('loyalty.tiersDescription', { max: MAX_TIERS })} />
          <CardContent className="flex flex-col gap-3">
            {draft.tiers.length === 0 && <p className="text-sm text-muted-foreground">{t('loyalty.tier.none')}</p>}
            {draft.tiers.map((tier, i) => (
              <div key={i} className="grid gap-3 sm:grid-cols-[1fr_1fr_8rem_auto] sm:items-start" data-testid="loyalty-tier">
                <FormField name="tier_name" label={t('loyalty.tier.name')} error={errors[`tiers.${i}.name`]}>
                  <Input disabled={!canManage} value={tier.name} maxLength={40} onChange={(e) => setTier(i, { name: e.target.value })} />
                </FormField>
                <FormField name="tier_min_points" label={t('loyalty.tier.minPoints')} error={errors[`tiers.${i}.min_points`]}>
                  <Input inputMode="numeric" className="font-mono" disabled={!canManage} value={tier.min_points} onChange={(e) => setTier(i, { min_points: e.target.value })} />
                </FormField>
                <FormField name="tier_bonus_percent" label={t('loyalty.tier.bonus')} error={errors[`tiers.${i}.bonus_percent`]}>
                  <Input inputMode="numeric" className="font-mono" disabled={!canManage} value={tier.bonus_percent} onChange={(e) => setTier(i, { bonus_percent: e.target.value })} />
                </FormField>
                {canManage && (
                  <Button type="button" variant="ghost" size="icon" className="sm:mt-6" aria-label={t('loyalty.tier.remove', { name: tier.name || String(i + 1) })} onClick={() => set({ tiers: draft.tiers.filter((_, j) => j !== i) })}>
                    <Trash2Icon />
                  </Button>
                )}
              </div>
            ))}
            {errors.tiers && <p role="alert" className="text-sm text-destructive">{errors.tiers}</p>}
            {canManage && draft.tiers.length < MAX_TIERS && (
              <div>
                <PageItem id="add">
                  {(words) => (
                    <Button type="button" variant="outline" size="sm" onClick={() => set({ tiers: [...draft.tiers, { name: '', min_points: '', bonus_percent: '0' }] })}>
                      <PlusIcon data-icon="inline-start" />
                      {words(t('loyalty.tier.add'))}
                    </Button>
                  )}
                </PageItem>
              </div>
            )}
          </CardContent>
        </Card>
        </PagePart>
        <PagePart id="actions">
          {canManage && (
            <div className="flex flex-col gap-6">
              {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
              <PageItem id="save">
                {(words) => (
                  <Button type="submit" className="self-start" disabled={save.isPending}>
                    {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                    {words(t('common.save'))}
                  </Button>
                )}
              </PageItem>
            </div>
          )}
        </PagePart>
      </PageForm>
      <PagePart id="note">
        <p className="text-sm text-muted-foreground">
          {rich(t('loyalty.history'), { customers: <Link to="/customers" className="underline">{t('loyalty.customers')}</Link> })}
        </p>
      </PagePart>
      <UnsavedGuard when={edited !== null} leavingRef={leavingRef} />
    </div>
  )
}
