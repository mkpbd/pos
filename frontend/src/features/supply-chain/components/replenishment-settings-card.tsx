import { useEffect } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { CardHead } from '@/components/common/card-head'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useBranchesQuery } from '@/features/branches/api'
import { useReplenishmentSettingsQuery, useSaveReplenishmentSettingsMutation, type ForecastMethod, type ReplenishmentSettings } from '@/features/supply-chain/api'
import type { AdminMessageKey } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { handleFormError } from '@/lib/forms'
import { compareDecimal, trimDecimal } from '@/lib/money'

const NONE = '__none__'

// Messages are dictionary keys (FormField shows them translated).
const days = (min: number, max: number, message: AdminMessageKey) =>
  z.string().trim().regex(/^\d{1,3}$/, message).refine((v) => Number(v) >= min && Number(v) <= max, message)

// SC8: the trend (this year ÷ last year) is clamped to these bounds.
const TREND = /^\d{1,2}(\.\d{1,2})?$/
const trend = (check: (v: string) => boolean, message: string) =>
  z.string().trim().regex(TREND, message).refine((v) => !TREND.test(v) || check(v), message)

const schema = z
  .object({
    source_store_id: z.string(),
    coverage_days: days(1, 180, 'supplyChain.settings.days1to180'),
    velocity_days: days(7, 180, 'supplyChain.settings.days7to180'),
    safety_days: days(0, 60, 'supplyChain.settings.days0to60'),
    forecast_method: z.enum(['recent', 'seasonal']),
    trend_min: trend((v) => compareDecimal(v, '0.1') >= 0 && compareDecimal(v, '1') <= 0, 'supplyChain.settings.trendMin'),
    trend_max: trend((v) => compareDecimal(v, '1') >= 0 && compareDecimal(v, '10') <= 0, 'supplyChain.settings.trendMax'),
  })
type Values = z.infer<typeof schema>

const toValues = (s: ReplenishmentSettings | undefined): Values => ({
  source_store_id: s?.source_store_id ?? NONE,
  coverage_days: String(s?.coverage_days ?? 14),
  velocity_days: String(s?.velocity_days ?? 30),
  safety_days: String(s?.safety_days ?? 3),
  forecast_method: s?.forecast_method ?? 'seasonal',
  trend_min: trimDecimal(s?.trend_min ?? '0.50'),
  trend_max: trimDecimal(s?.trend_max ?? '2.00'),
})

const METHODS: ForecastMethod[] = ['seasonal', 'recent']

function SourceStoreSelect({ label, value, onChange, invalid }: { label: string; value: string; onChange: (v: string) => void; invalid?: boolean }) {
  const t = useT()
  const branches = useBranchesQuery({ page: 1, per_page: 100, is_active: true })
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-full" aria-label={label} aria-invalid={invalid || undefined}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{t('supplyChain.settings.noCentralStore')}</SelectItem>
        {(branches.data?.items ?? []).map((b) => {
          const stores = b.stores.filter((s) => s.is_active || s.id === value)
          return stores.length === 0 ? null : (
            <SelectGroup key={b.id}>
              <SelectLabel>{b.name}</SelectLabel>
              {stores.map((s) => <SelectItem key={s.id} value={s.id}>{s.name} <span className="text-muted-foreground">({s.code})</span></SelectItem>)}
            </SelectGroup>
          )
        })}
      </SelectContent>
    </Select>
  )
}

/** Organization-wide replenishment settings used by reorder suggestions. */
export function ReplenishmentSettingsCard() {
  const t = useT()
  const settings = useReplenishmentSettingsQuery()
  const save = useSaveReplenishmentSettingsMutation()
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(undefined) })
  const { errors, isDirty } = form.formState

  useEffect(() => {
    if (settings.data) form.reset(toValues(settings.data))
  }, [settings.data, form])

  const onSubmit = form.handleSubmit((v) =>
    save.mutate(
      {
        source_store_id: v.source_store_id === NONE ? null : v.source_store_id,
        coverage_days: Number(v.coverage_days),
        velocity_days: Number(v.velocity_days),
        safety_days: Number(v.safety_days),
        forecast_method: v.forecast_method,
        trend_min: v.trend_min.trim(),
        trend_max: v.trend_max.trim(),
      },
      {
        onSuccess: (saved) => {
          form.reset(toValues(saved))
          toast.success(t('supplyChain.settings.saved'))
        },
        onError: (e) => handleFormError(e, form.setError, ['source_store_id', 'coverage_days', 'velocity_days', 'safety_days', 'forecast_method', 'trend_min', 'trend_max']),
      },
    ),
  )

  return (
    <Card>
      <CardHead title={t('supplyChain.settings.title')} description={t('supplyChain.settings.description')} />
      {settings.isPending ? (
        <CardContent><LoadingState rows={3} label={t('supplyChain.settings.loading')} /></CardContent>
      ) : settings.error ? (
        <CardContent><ErrorState error={settings.error} onRetry={() => settings.refetch()} /></CardContent>
      ) : (
        <form onSubmit={onSubmit} noValidate>
          <PageFields as={CardContent} className="grid gap-4 sm:grid-cols-2">
            <FormField name="source_store_id" label={t('supplyChain.settings.centralStore')} error={errors.source_store_id?.message} hint={t('supplyChain.settings.centralStoreHint')} className="sm:col-span-2">
              {(label) => <Controller control={form.control} name="source_store_id" render={({ field }) => <SourceStoreSelect label={label} value={field.value} onChange={field.onChange} invalid={!!errors.source_store_id} />} />}
            </FormField>
            <FormField name="coverage_days" label={t('supplyChain.settings.coverage')} error={errors.coverage_days?.message} hint={t('supplyChain.settings.coverageHint')}>
              <Input inputMode="numeric" {...form.register('coverage_days')} />
            </FormField>
            <FormField name="velocity_days" label={t('supplyChain.settings.velocity')} error={errors.velocity_days?.message} hint={t('supplyChain.settings.velocityHint')}>
              <Input inputMode="numeric" {...form.register('velocity_days')} />
            </FormField>
            <FormField name="safety_days" label={t('supplyChain.settings.safety')} error={errors.safety_days?.message} hint={t('supplyChain.settings.safetyHint')}>
              <Input inputMode="numeric" {...form.register('safety_days')} />
            </FormField>
            <FormField name="forecast_method" label={t('supplyChain.settings.method')} error={errors.forecast_method?.message} hint={t('supplyChain.settings.methodHint')}>
              {(label) => (
                <Controller
                  control={form.control}
                  name="forecast_method"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger className="w-full" aria-label={label}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {METHODS.map((value) => <SelectItem key={value} value={value}>{t(`supplyChain.settings.method.${value}`)}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                />
              )}
            </FormField>
            <FormField name="trend_min" label={t('supplyChain.settings.trendAtLeast')} error={errors.trend_min?.message} hint={t('supplyChain.settings.trendAtLeastHint')}>
              <Input inputMode="decimal" {...form.register('trend_min')} />
            </FormField>
            <FormField name="trend_max" label={t('supplyChain.settings.trendAtMost')} error={errors.trend_max?.message} hint={t('supplyChain.settings.trendAtMostHint')}>
              <Input inputMode="decimal" {...form.register('trend_max')} />
            </FormField>
          </PageFields>
          <CardFooter className="justify-end pt-4">
            <PageItem id="save">
              {(words) => (
                <Button type="submit" disabled={save.isPending || !isDirty}>
                  {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                  {words(t('supplyChain.settings.save'))}
                </Button>
              )}
            </PageItem>
          </CardFooter>
        </form>
      )}
    </Card>
  )
}
