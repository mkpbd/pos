import { useState, type FormEvent } from 'react'
import { Loader2Icon } from 'lucide-react'
import { FormField, RequiredStar } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useCreateWebhookMutation, useUpdateWebhookMutation, type WebhookEndpoint, type WebhookEventInfo } from '@/features/webhooks/api'
import { errorMessage } from '@/i18n/api-errors'
import { enumLabel } from '@/i18n/labels'
import { useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'

type Errors = { url?: string; description?: string; events?: string; form?: string }

const URL_MAX = 2048
const DESCRIPTION_MAX = 200

function toErrors(error: unknown): Errors {
  if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
    const f = error.fieldErrors
    const events = Object.entries(f).find(([k]) => k === 'events' || k.startsWith('events.'))?.[1]?.[0]
    const mapped = { url: f.url?.[0], description: f.description?.[0], events }
    if (mapped.url || mapped.description || mapped.events) return mapped
  }
  return { form: errorMessage(error) }
}

type Props = {
  /** null = add a new endpoint. */
  endpoint: WebhookEndpoint | null
  events: WebhookEventInfo[]
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Called with the new endpoint's secret after an add. */
  onCreated: (endpoint: WebhookEndpoint, secret: string) => void
}

/** Add or change a webhook endpoint: https address, note, events to send, on/off (WH1). */
export function EndpointDialog({ endpoint, events, open, onOpenChange, onCreated }: Props) {
  const t = useT()
  const create = useCreateWebhookMutation()
  const update = useUpdateWebhookMutation()
  const [url, setUrl] = useState(endpoint?.url ?? '')
  const [description, setDescription] = useState(endpoint?.description ?? '')
  const [selected, setSelected] = useState<string[]>(endpoint?.events ?? [])
  const [active, setActive] = useState(endpoint?.is_active ?? true)
  const [errors, setErrors] = useState<Errors>({})
  const pending = create.isPending || update.isPending

  const toggle = (key: string, on: boolean) => setSelected((s) => (on ? [...s.filter((k) => k !== key), key] : s.filter((k) => k !== key)))

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = url.trim()
    const next: Errors = {
      url: !trimmed ? t('webhooks.validation.url') : !/^https:\/\/\S+$/i.test(trimmed) ? t('webhooks.validation.https') : undefined,
      events: selected.length === 0 ? t('webhooks.validation.events') : undefined,
    }
    setErrors(next)
    if (next.url || next.events) return
    // Keep the catalog order.
    const input = { url: trimmed, description: description.trim() || null, events: events.map((e) => e.key).filter((k) => selected.includes(k)), is_active: active }
    if (endpoint) {
      update.mutate({ id: endpoint.id, ...input }, { onSuccess: () => onOpenChange(false), onError: (e) => setErrors(toErrors(e)) })
    } else {
      create.mutate(input, {
        onSuccess: (created) => {
          onOpenChange(false)
          onCreated(created, created.secret)
        },
        onError: (e) => setErrors(toErrors(e)),
      })
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t(endpoint ? 'webhooks.edit' : 'webhooks.add')}</DialogTitle>
          <DialogDescription>{t('webhooks.dialogHelp')}</DialogDescription>
        </DialogHeader>
        <form id="webhook-form" onSubmit={onSubmit} noValidate aria-label={t('webhooks.form')} className="flex flex-col gap-4">
          {errors.form && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{errors.form}</p>}
          <p className="-mb-2 text-sm text-muted-foreground">{t('common.requiredNote')}</p>
          <FormField label={t('webhooks.url')} error={errors.url} hint={t('webhooks.urlHint')} required>
            <Input type="url" inputMode="url" maxLength={URL_MAX} placeholder="https://example.com/webhooks/pos" value={url} onChange={(e) => setUrl(e.target.value)} />
          </FormField>
          <FormField label={t('webhooks.note')} error={errors.description} hint={t('webhooks.noteHint')}>
            <Input maxLength={DESCRIPTION_MAX} value={description} onChange={(e) => setDescription(e.target.value)} />
          </FormField>
          <fieldset className="flex flex-col gap-2" aria-describedby={errors.events ? 'webhook-events-error' : undefined}>
            <legend className="mb-1 flex items-center gap-0.5 text-sm font-medium">{t('webhooks.events')}<RequiredStar /></legend>
            {events.map((e) => (
              <div key={e.key} className="flex items-start gap-2">
                <Checkbox id={`webhook-event-${e.key}`} checked={selected.includes(e.key)} onCheckedChange={(v) => toggle(e.key, v === true)} className="mt-0.5" />
                <Label htmlFor={`webhook-event-${e.key}`} className="flex flex-col items-start gap-0.5 font-normal">
                  <span className="font-mono text-sm">{e.key}</span>
                  <span className="text-xs text-muted-foreground">{enumLabel(t, 'webhooks.event', e.key, e.description)}</span>
                </Label>
              </div>
            ))}
            {errors.events && <p id="webhook-events-error" role="alert" className="text-sm text-destructive">{errors.events}</p>}
          </fieldset>
          <div className="flex items-center gap-2">
            <Switch id="webhook-active" checked={active} onCheckedChange={setActive} />
            <Label htmlFor="webhook-active">{t('webhooks.active')}</Label>
          </div>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button type="submit" form="webhook-form" disabled={pending}>
            {pending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t(endpoint ? 'common.save' : 'webhooks.add')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
