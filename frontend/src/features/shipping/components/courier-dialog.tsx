import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useSaveCourierMutation, type Courier } from '@/features/shipping/api'
import { COURIER_FIELDS, courierSchema, toCourierInput, toCourierValues, trackingUrl, type CourierValues } from '@/features/shipping/shipping'
import { handleFormError } from '@/lib/forms'
import { useT } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'

type Props = {
  /** null = new courier. Render with a `key` so each opening starts fresh. */
  courier: Courier | null
  nextSortOrder: number
  onClose: () => void
}

export function CourierDialog({ courier, nextSortOrder, onClose }: Props) {
  const t = useT()
  const save = useSaveCourierMutation()
  const form = useForm<CourierValues>({ resolver: zodResolver(courierSchema), defaultValues: toCourierValues(courier, nextSortOrder) })
  const { errors } = form.formState
  const [isActive, template] = useWatch({ control: form.control, name: ['is_active', 'tracking_url_template'] })
  const example = courierSchema.shape.tracking_url_template.safeParse(template).success ? trackingUrl(template.trim(), 'ABC123') : null

  const onSubmit = form.handleSubmit((values) =>
    save.mutate(
      { id: courier?.id, input: toCourierInput(values) },
      {
        onSuccess: (saved) => {
          toast.success(t('shipping.saved', { name: saved.name }))
          onClose()
        },
        onError: (error) => handleFormError(error, form.setError, COURIER_FIELDS),
      },
    ),
  )

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !save.isPending) onClose() }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{courier ? t('shipping.edit', { name: courier.name }) : t('shipping.couriers.new')}</DialogTitle>
          <DialogDescription>{t('shipping.courier.description')}</DialogDescription>
        </DialogHeader>
        <form id="courier-form" noValidate onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('shipping.name')} error={errors.name?.message} className="sm:col-span-2">
            <Input autoFocus maxLength={80} placeholder={t('shipping.courier.namePlaceholder')} {...form.register('name')} />
          </FormField>
          <FormField label={t('shipping.courier.phone')} error={errors.phone?.message}>
            <Input type="tel" maxLength={20} {...form.register('phone')} />
          </FormField>
          <FormField label={t('shipping.sortOrder')} error={errors.sort_order?.message}>
            <Input type="number" min={0} {...form.register('sort_order', { valueAsNumber: true })} />
          </FormField>
          <FormField
            label={t('shipping.courier.tracking')}
            error={errors.tracking_url_template?.message}
            className="sm:col-span-2"
            hint={example ? rich(t('shipping.courier.example'), { url: <span className="break-all">{example}</span> }) : rich(t('shipping.courier.trackingHint'), { placeholder: <code>{'{tracking}'}</code> })}
          >
            <Input type="url" maxLength={500} placeholder="https://courier.example/track?id={tracking}" {...form.register('tracking_url_template')} />
          </FormField>
          <div className="flex items-center gap-2 sm:col-span-2">
            <Switch id="courier-active" checked={isActive} onCheckedChange={(v) => form.setValue('is_active', v, { shouldDirty: true })} />
            <Label htmlFor="courier-active" className="font-normal">{t('shipping.courier.activeLabel')}</Label>
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>{t('shipping.cancel')}</Button>
          <Button type="submit" form="courier-form" disabled={save.isPending}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {courier ? t('shipping.courier.save') : t('shipping.courier.add')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
