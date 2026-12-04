import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useSaveMethodMutation, type ShippingMethod, type ShippingZone } from '@/features/shipping/api'
import { METHOD_DESCRIPTION_MAX, METHOD_FIELDS, METHOD_NAME_MAX, methodSchema, toMethodInput, toMethodValues, type MethodValues } from '@/features/shipping/shipping'
import { BanglaTranslations } from '@/features/translations/components/bangla-translations'
import { handleTranslatedFormError, rhfBnErrors } from '@/features/translations/translations'
import { useT } from '@/i18n/use-i18n'

type Props = {
  zone: ShippingZone
  /** null = new method. Render with a `key` so each opening starts fresh. */
  method: ShippingMethod | null
  currency: string | undefined
  onClose: () => void
}

export function MethodDialog({ zone, method, currency, onClose }: Props) {
  const t = useT()
  const save = useSaveMethodMutation()
  const form = useForm<MethodValues>({ resolver: zodResolver(methodSchema), defaultValues: toMethodValues(method, zone.methods.length) })
  const { errors } = form.formState
  const [codAllowed, isActive, name, description, weightPricing] = useWatch({ control: form.control, name: ['cod_allowed', 'is_active', 'name', 'description', 'weight_pricing'] })

  const onSubmit = form.handleSubmit((values) =>
    save.mutate(
      { zoneId: zone.id, id: method?.id, input: toMethodInput(values, method?.translations) },
      {
        onSuccess: (saved) => {
          toast.success(t('shipping.saved', { name: saved.name }))
          onClose()
        },
        onError: (error) => handleTranslatedFormError(error, form.setError, METHOD_FIELDS),
      },
    ),
  )

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !save.isPending) onClose() }}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{method ? t('shipping.edit', { name: method.name }) : t('shipping.method.new', { zone: zone.name })}</DialogTitle>
          <DialogDescription>{t('shipping.method.description')}</DialogDescription>
        </DialogHeader>
        <form id="method-form" noValidate onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('shipping.name')} error={errors.name?.message} className="sm:col-span-2">
            <Input autoFocus maxLength={METHOD_NAME_MAX} placeholder={t('shipping.method.namePlaceholder')} {...form.register('name')} />
          </FormField>
          <FormField label={t('shipping.method.descriptionOptional')} error={errors.description?.message} className="sm:col-span-2">
            <Textarea rows={2} maxLength={METHOD_DESCRIPTION_MAX} {...form.register('description')} />
          </FormField>
          <FormField label={currency ? t('shipping.method.feeWithCurrency', { currency }) : t('shipping.method.fee')} error={errors.fee?.message}>
            <Input inputMode="decimal" className="font-mono" {...form.register('fee')} />
          </FormField>
          <FormField label={currency ? t('shipping.method.freeOverWithCurrency', { currency }) : t('shipping.method.freeOver')} error={errors.free_over?.message} hint={t('shipping.method.freeOverHint')}>
            <Input inputMode="decimal" className="font-mono" {...form.register('free_over')} />
          </FormField>
          <FormField label={t('shipping.method.etaFrom')} error={errors.eta_min_days?.message}>
            <Input type="number" min={0} max={30} {...form.register('eta_min_days', { valueAsNumber: true })} />
          </FormField>
          <FormField label={t('shipping.method.etaTo')} error={errors.eta_max_days?.message}>
            <Input type="number" min={0} max={30} {...form.register('eta_max_days', { valueAsNumber: true })} />
          </FormField>
          <div className="flex items-center gap-2 sm:col-span-2">
            <Switch id="method-cod" checked={codAllowed} onCheckedChange={(v) => form.setValue('cod_allowed', v, { shouldDirty: true })} />
            <Label htmlFor="method-cod" className="font-normal">{t('shipping.method.codAllowed')}</Label>
          </div>
          {codAllowed && (
            <FormField label={currency ? t('shipping.method.codFeeWithCurrency', { currency }) : t('shipping.method.codFee')} error={errors.cod_fee?.message}>
              <Input inputMode="decimal" className="font-mono" {...form.register('cod_fee')} />
            </FormField>
          )}
          <div className="flex items-center gap-2 sm:col-span-2">
            <Switch id="method-weight" checked={weightPricing} onCheckedChange={(v) => form.setValue('weight_pricing', v, { shouldDirty: true })} />
            <Label htmlFor="method-weight" className="font-normal">{t('shipping.method.weightPricing')}</Label>
          </div>
          {weightPricing && (
            <>
              <FormField label={t('shipping.method.kgIncluded')} error={errors.weight_included_kg?.message} hint={t('shipping.method.kgIncludedHint')}>
                <Input inputMode="decimal" className="font-mono" {...form.register('weight_included_kg')} />
              </FormField>
              <FormField label={currency ? t('shipping.method.perKgWithCurrency', { currency }) : t('shipping.method.perKg')} error={errors.fee_per_extra_kg?.message} hint={t('shipping.method.perKgHint')}>
                <Input inputMode="decimal" className="font-mono" {...form.register('fee_per_extra_kg')} />
              </FormField>
            </>
          )}
          <FormField label={t('shipping.sortOrder')} error={errors.sort_order?.message}>
            <Input type="number" min={0} {...form.register('sort_order', { valueAsNumber: true })} />
          </FormField>
          <div className="flex items-center gap-2 sm:col-span-2">
            <Switch id="method-active" checked={isActive} onCheckedChange={(v) => form.setValue('is_active', v, { shouldDirty: true })} />
            <Label htmlFor="method-active" className="font-normal">{t('shipping.active')}</Label>
          </div>
          <Controller control={form.control} name="translations.bn" render={({ field }) => (
            <BanglaTranslations
              className="sm:col-span-2"
              fields={[
                { name: 'name', label: t('shipping.name'), base: name, max: METHOD_NAME_MAX },
                { name: 'description', label: t('shipping.method.descriptionLabel'), base: description, kind: 'textarea', max: METHOD_DESCRIPTION_MAX },
              ]}
              value={field.value}
              onChange={field.onChange}
              errors={rhfBnErrors(errors.translations)}
            />
          )} />
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>{t('shipping.cancel')}</Button>
          <Button type="submit" form="method-form" disabled={save.isPending}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {method ? t('shipping.method.save') : t('shipping.method.add')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
