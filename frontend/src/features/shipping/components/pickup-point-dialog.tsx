import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useSavePickupPointMutation, type PickupPoint, type PickupStore } from '@/features/shipping/api'
import { PICKUP_POINT_FIELDS, pickupPointSchema, toPickupPointInput, toPickupPointValues, type PickupPointValues } from '@/features/shipping/shipping'
import { handleFormError } from '@/lib/forms'
import { useT } from '@/i18n/use-i18n'

type Props = {
  /** null = new pickup point. Render with a `key` so each opening starts fresh. */
  point: PickupPoint | null
  /** The active stores a pickup point may be added for (BD3: one per store). */
  stores: PickupStore[]
  nextSortOrder: number
  onClose: () => void
}

export function PickupPointDialog({ point, stores, nextSortOrder, onClose }: Props) {
  const t = useT()
  const save = useSavePickupPointMutation()
  const form = useForm<PickupPointValues>({ resolver: zodResolver(pickupPointSchema), defaultValues: toPickupPointValues(point, nextSortOrder) })
  const { errors } = form.formState
  const isActive = useWatch({ control: form.control, name: 'is_active' })

  const onSubmit = form.handleSubmit((values) =>
    save.mutate(
      { id: point?.id, input: toPickupPointInput(values) },
      {
        onSuccess: (saved) => {
          toast.success(t('shipping.saved', { name: saved.name }))
          onClose()
        },
        onError: (error) => handleFormError(error, form.setError, PICKUP_POINT_FIELDS),
      },
    ),
  )

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !save.isPending) onClose() }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{point ? t('shipping.edit', { name: point.name }) : t('shipping.pickupPoints.new')}</DialogTitle>
          <DialogDescription>{t('shipping.pickupPoint.description')}</DialogDescription>
        </DialogHeader>
        <form id="pickup-point-form" noValidate onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('shipping.pickupPoint.store')} error={errors.store_id?.message} hint={t('shipping.pickupPoint.storeHint')} className="sm:col-span-2">
            <Controller
              control={form.control}
              name="store_id"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full" aria-label={t('shipping.pickupPoint.store')} aria-invalid={errors.store_id ? true : undefined}><SelectValue placeholder={t('shipping.pickupPoint.storePlaceholder')} /></SelectTrigger>
                  <SelectContent>
                    {stores.map((s) => <SelectItem key={s.id} value={s.id}>{s.name} · {s.branch_name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>
          <FormField label={t('shipping.name')} error={errors.name?.message} className="sm:col-span-2">
            <Input autoFocus maxLength={60} placeholder={t('shipping.pickupPoint.namePlaceholder')} {...form.register('name')} />
          </FormField>
          <FormField label={t('shipping.pickupPoint.instructions')} error={errors.instructions?.message} hint={t('shipping.pickupPoint.instructionsHint')} className="sm:col-span-2">
            <Textarea rows={2} maxLength={300} {...form.register('instructions')} />
          </FormField>
          <FormField label={t('shipping.sortOrder')} error={errors.sort_order?.message}>
            <Input type="number" min={0} {...form.register('sort_order', { valueAsNumber: true })} />
          </FormField>
          <div className="flex items-center gap-2 self-end pb-2">
            <Switch id="pickup-point-active" checked={isActive} onCheckedChange={(v) => form.setValue('is_active', v, { shouldDirty: true })} />
            <Label htmlFor="pickup-point-active" className="font-normal">{t('shipping.pickupPoint.activeLabel')}</Label>
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>{t('shipping.cancel')}</Button>
          <Button type="submit" form="pickup-point-form" disabled={save.isPending}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {point ? t('shipping.pickupPoint.save') : t('shipping.pickupPoint.add')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
