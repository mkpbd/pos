import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { CopyIcon, Loader2Icon, PlugZapIcon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { COURIER_PROVIDERS, useSaveCourierMutation, useTestCourierMutation, type Courier, type CourierProvider } from '@/features/shipping/api'
import { COURIER_FIELDS, PATHAO_TRACKING, STEADFAST_TRACKING, courierSchema, toCourierInput, toCourierValues, trackingUrl, type CourierValues } from '@/features/shipping/shipping'
import { errorMessage } from '@/i18n/api-errors'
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
  const [isActive, template, provider, sandbox] = useWatch({ control: form.control, name: ['is_active', 'tracking_url_template', 'provider', 'sandbox'] })
  const pathao = provider === 'pathao'
  const keysSaved = courier?.api_connected === true && courier.provider === provider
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
      {/* UX-WO-05: a stray click outside keeps pasted API keys; Cancel, × and Esc still close. */}
      <DialogContent className="sm:max-w-lg" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{courier ? t('shipping.edit', { name: courier.name }) : t('shipping.couriers.new')}</DialogTitle>
          <DialogDescription>{t('shipping.courier.description')}</DialogDescription>
        </DialogHeader>
        <p className="-mb-2 text-sm text-muted-foreground">{t('common.requiredNote')}</p>
        <form id="courier-form" noValidate onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('shipping.name')} error={errors.name?.message} className="sm:col-span-2" required>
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
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="courier-provider">{t('shipping.courier.api')}</Label>
            <Select
              value={provider || 'none'}
              onValueChange={(v) => {
                const next = (COURIER_PROVIDERS as readonly string[]).includes(v) ? (v as CourierProvider) : ''
                form.setValue('provider', next, { shouldDirty: true })
                // Offer the courier's tracking page when there is no link yet (or it is the other courier's).
                const current = form.getValues('tracking_url_template').trim()
                const offered = next === 'steadfast' ? STEADFAST_TRACKING : next === 'pathao' ? PATHAO_TRACKING : null
                if (offered && (!current || current === STEADFAST_TRACKING || current === PATHAO_TRACKING)) form.setValue('tracking_url_template', offered, { shouldDirty: true })
              }}
            >
              <SelectTrigger id="courier-provider" className="w-full" aria-describedby="courier-provider-hint"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t('shipping.courier.apiNone')}</SelectItem>
                <SelectItem value="steadfast">{t('shipping.courier.apiSteadfast')}</SelectItem>
                <SelectItem value="pathao">{t('shipping.courier.apiPathao')}</SelectItem>
              </SelectContent>
            </Select>
            <p id="courier-provider-hint" className="text-sm text-muted-foreground">{pathao ? t('shipping.courier.apiHintOnPathao') : provider ? t('shipping.courier.apiHintOn') : t('shipping.courier.apiHint')}</p>
          </div>
          {provider && (
            <>
              <FormField label={t(pathao ? 'shipping.courier.clientId' : 'shipping.courier.apiKey')} error={errors.api_key?.message} hint={keysSaved ? t('shipping.courier.keySaved') : undefined}>
                <Input type="password" autoComplete="off" maxLength={200} placeholder={keysSaved ? '••••••••' : undefined} {...form.register('api_key')} />
              </FormField>
              <FormField label={t(pathao ? 'shipping.courier.clientSecret' : 'shipping.courier.secretKey')} error={errors.secret_key?.message} hint={keysSaved ? t('shipping.courier.keySaved') : undefined}>
                <Input type="password" autoComplete="off" maxLength={200} placeholder={keysSaved ? '••••••••' : undefined} {...form.register('secret_key')} />
              </FormField>
              {pathao && (
                <>
                  <FormField label={t('shipping.courier.storeId')} error={errors.store_id?.message} hint={t('shipping.courier.storeIdHint')}>
                    <Input inputMode="numeric" maxLength={10} {...form.register('store_id')} />
                  </FormField>
                  <div className="flex items-center gap-2 self-end pb-2">
                    <Switch id="courier-sandbox" checked={sandbox} onCheckedChange={(v) => form.setValue('sandbox', v, { shouldDirty: true })} />
                    <Label htmlFor="courier-sandbox" className="font-normal">{t('shipping.courier.sandbox')}</Label>
                  </div>
                </>
              )}
              {courier?.webhook && keysSaved && <CourierApiPanel courier={courier} webhook={courier.webhook} />}
            </>
          )}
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

/** SHIP1: the webhook address and token to enter in the courier's merchant panel, and a check of the saved keys. */
function CourierApiPanel({ courier, webhook }: { courier: Courier; webhook: { url: string; token: string } }) {
  const t = useT()
  // SHIP2: Pathao calls the token its webhook secret.
  const pathao = courier.provider === 'pathao'
  const rows = [
    ['webhookUrl', webhook.url],
    [pathao ? 'webhookSecret' : 'webhookToken', webhook.token],
  ] as const
  const test = useTestCourierMutation()
  const copy = (text: string) =>
    void navigator.clipboard?.writeText(text).then(() => toast.success(t('shipping.courier.copied')), () => toast.error(t('shipping.courier.copyFailed')))

  return (
    <div className="flex flex-col gap-3 rounded-md border bg-muted/30 p-3 text-sm sm:col-span-2" data-testid="courier-api-panel">
      <p className="text-muted-foreground">{t(pathao ? 'shipping.courier.webhookHintPathao' : 'shipping.courier.webhookHint')}</p>
      {rows.map(([key, value]) => (
        <div key={key} className="flex flex-col gap-1">
          <span className="font-medium">{t(`shipping.courier.${key}`)}</span>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded bg-background px-2 py-1 text-xs" title={value}>{value}</code>
            <Button type="button" variant="outline" size="icon-sm" aria-label={t('shipping.courier.copy', { what: t(`shipping.courier.${key}`) })} onClick={() => copy(value)}><CopyIcon /></Button>
          </div>
        </div>
      ))}
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={test.isPending}
          onClick={() =>
            test.mutate(courier.id, {
              onSuccess: (r) =>
                toast.success(r.store_name != null ? t('shipping.courier.testOkStore', { name: courier.name, store: r.store_name }) : t('shipping.courier.testOk', { name: courier.name, balance: r.balance ?? '' })),
              onError: (e) => toast.error(errorMessage(e)),
            })
          }
        >
          {test.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <PlugZapIcon data-icon="inline-start" />} {t('shipping.courier.test')}
        </Button>
      </div>
    </div>
  )
}
