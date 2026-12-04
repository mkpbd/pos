import { useState } from 'react'
import { Link } from 'react-router'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { pointsValue, useLoyaltySettingsQuery, useSaveLoyaltySettingsMutation, type LoyaltySettings } from '@/features/loyalty/api'
import { useI18n } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'
import { fieldErrorMap } from '@/lib/forms'
import { isZeroDecimal, MONEY_PATTERN } from '@/lib/money'

type Draft = { is_enabled: boolean; spend_amount: string; points_per_spend: string; point_value: string; min_redeem_points: string }

const toDraft = (s: LoyaltySettings): Draft => ({
  is_enabled: s.is_enabled,
  spend_amount: s.spend_amount,
  points_per_spend: String(s.points_per_spend),
  point_value: s.point_value,
  min_redeem_points: String(s.min_redeem_points),
})

const WHOLE = /^\d{1,9}$/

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
  const [errors, setErrors] = useState<Record<string, string>>({})

  if (isPending) return <LoadingState rows={4} label={t('loyalty.loading')} />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />

  const draft = edited ?? toDraft(data)
  const set = (patch: Partial<Draft>) => setEdited({ ...draft, ...patch })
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
    if (Object.keys(local).length > 0) return setErrors(local)
    setErrors({})
    save.mutate({
      is_enabled: draft.is_enabled,
      spend_amount: draft.spend_amount.trim(),
      points_per_spend: Number(draft.points_per_spend.trim()),
      point_value: draft.point_value.trim(),
      min_redeem_points: Number(draft.min_redeem_points.trim()),
    }, {
      onSuccess: () => { setEdited(null); toast.success(t('loyalty.saved')) },
      onError: (err) => setErrors(fieldErrorMap(err)),
    })
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader title={t('loyalty.title')} description={t('loyalty.description')} />
      <Card>
        <CardHeader><CardTitle>{t('loyalty.rules')}</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
            <div className="flex items-center gap-2 sm:col-span-2">
              <Switch id="loyalty-enabled" checked={draft.is_enabled} onCheckedChange={(v) => set({ is_enabled: v })} disabled={!canManage} />
              <Label htmlFor="loyalty-enabled" className="font-normal">{t('loyalty.enabled')}</Label>
            </div>
            <FormField label={t('loyalty.spend', { currency: currency ?? '' })} error={errors.spend_amount}>
              <Input inputMode="decimal" className="font-mono" disabled={!canManage} value={draft.spend_amount} onChange={(e) => set({ spend_amount: e.target.value })} />
            </FormField>
            <FormField label={t('loyalty.earns')} error={errors.points_per_spend}>
              <Input inputMode="numeric" className="font-mono" disabled={!canManage} value={draft.points_per_spend} onChange={(e) => set({ points_per_spend: e.target.value })} />
            </FormField>
            <FormField label={t('loyalty.pointValue', { currency: currency ?? '' })} error={errors.point_value}>
              <Input inputMode="decimal" className="font-mono" disabled={!canManage} value={draft.point_value} onChange={(e) => set({ point_value: e.target.value })} />
            </FormField>
            <FormField label={t('loyalty.minRedeem')} error={errors.min_redeem_points}>
              <Input inputMode="numeric" className="font-mono" disabled={!canManage} value={draft.min_redeem_points} onChange={(e) => set({ min_redeem_points: e.target.value })} />
            </FormField>
            {validSpend && validPoints && validValue && (
              <p className="text-sm text-muted-foreground sm:col-span-2" data-testid="loyalty-example">
                {t('loyalty.example', { spend: money(draft.spend_amount, currency), points: draft.points_per_spend.trim(), worth: money(pointsValue(Number(draft.points_per_spend.trim()), draft.point_value.trim()), currency) })}{' '}
                {t('loyalty.exampleRule')}
              </p>
            )}
            {errors.form && <p role="alert" className="text-sm text-destructive sm:col-span-2">{errors.form}</p>}
            {canManage && (
              <div className="sm:col-span-2">
                <Button type="submit" disabled={save.isPending}>
                  {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                  {t('common.save')}
                </Button>
              </div>
            )}
          </form>
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground">
        {rich(t('loyalty.history'), { customers: <Link to="/customers" className="underline">{t('loyalty.customers')}</Link> })}
      </p>
    </div>
  )
}
