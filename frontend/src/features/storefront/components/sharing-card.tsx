import { useId, useState, type FormEvent } from 'react'
import { ExternalLinkIcon, Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { PageFields, PageItem } from '@/components/common/page-part'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useSaveStorefrontSettingsMutation, type StorefrontSettings } from '@/features/storefront/api'
import { cleanPhone, whatsappDigits, whatsappNumberProblem } from '@/features/storefront/whatsapp'
import { fieldErrorMap } from '@/lib/forms'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { useReportDirty } from '@/lib/dirty-parts'

type Toggle = 'share_buttons' | 'whatsapp_order_button' | 'whatsapp_chat_button'

/**
 * P2b "Sharing & WhatsApp": share buttons on store pages, the shop's WhatsApp number, the
 * "Order on WhatsApp" button and the floating chat button. Render with `key` = the saved number.
 */
export function SharingCard({ settings, canManage }: { settings: StorefrontSettings; canManage: boolean }) {
  const id = useId()
  const t = useT()
  const save = useSaveStorefrontSettingsMutation()
  const saved = settings.whatsapp_number ?? null
  const [number, setNumber] = useState(saved ? `+${saved}` : '')
  const [error, setError] = useState<string | null>(null)
  const [toggleError, setToggleError] = useState<string | null>(null)
  const busy = !canManage || save.isPending
  const dirty = whatsappDigits(number) !== (saved ?? '')
  useReportDirty('sharing', dirty)

  const values: Record<Toggle, boolean> = {
    share_buttons: settings.share_buttons ?? true,
    whatsapp_order_button: settings.whatsapp_order_button ?? true,
    whatsapp_chat_button: settings.whatsapp_chat_button ?? true,
  }

  const toggle = (field: Toggle, on: boolean, done: string) => {
    setToggleError(null)
    save.mutate({ [field]: on }, { onSuccess: () => toast.success(done), onError: (e) => setToggleError(fieldErrorMap(e)[field] ?? fieldErrorMap(e).form ?? errorMessage(e)) })
  }

  const saveNumber = (e: FormEvent) => {
    e.preventDefault()
    const problem = whatsappNumberProblem(number)
    setError(problem)
    if (problem) return
    const value = cleanPhone(number)
    save.mutate(
      { whatsapp_number: value === '' ? null : value },
      {
        onSuccess: (s) => toast.success(s.whatsapp_number ? t('storeAdmin.sharing.numberSaved', { number: s.whatsapp_number }) : t('storeAdmin.sharing.numberRemoved')),
        onError: (err) => {
          const map = fieldErrorMap(err)
          setError(map.whatsapp_number ?? map.form ?? errorMessage(err))
        },
      },
    )
  }

  const needsNumber = saved ? undefined : t('storeAdmin.sharing.needsNumber')

  return (
    <Card>
      <CardHead title={t('storeAdmin.sharing.title')} description={t('storeAdmin.sharing.description')} />
      <PageFields as={CardContent} className="flex flex-col gap-5">
        <PageItem id="share_buttons">
          {(words, help) => (
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <Switch
                  id={`${id}-share`}
                  checked={values.share_buttons}
                  disabled={busy}
                  aria-describedby={`${id}-share-help`}
                  onCheckedChange={(on) => toggle('share_buttons', on, on ? t('storeAdmin.sharing.shareOn') : t('storeAdmin.sharing.shareOff'))}
                />
                <Label htmlFor={`${id}-share`}>{words(t('storeAdmin.sharing.showShare'))}</Label>
              </div>
              <p id={`${id}-share-help`} className="text-sm text-muted-foreground">
                {help(t('storeAdmin.sharing.shareHelp'))}
              </p>
            </div>
          )}
        </PageItem>

        <PageItem id="whatsapp_number">
          {(words, help) => (
            <form onSubmit={saveNumber} noValidate className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-number`}>{words(t('storeAdmin.sharing.number'))}</Label>
              <div className="flex flex-wrap items-start gap-2">
                <Input
                  id={`${id}-number`}
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  className="w-full sm:w-64"
                  placeholder="01712345678"
                  value={number}
                  disabled={!canManage}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={`${id}-number-help`}
                  onChange={(e) => {
                    setNumber(e.target.value)
                    if (error) setError(null)
                  }}
                />
                {canManage && (
                  <PageItem id="save_number">
                    {(own) => (
                      <Button type="submit" variant="outline" disabled={save.isPending || !dirty}>
                        {save.isPending && dirty && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                        {own(t('storeAdmin.sharing.saveNumber'))}
                      </Button>
                    )}
                  </PageItem>
                )}
              </div>
              <p id={`${id}-number-help`} className={error ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
                {error ?? help(t('storeAdmin.sharing.numberHelp'))}
              </p>
              {saved && (
                <PageItem id="try_link">
                  <a href={`https://wa.me/${saved}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 self-start text-sm text-primary underline-offset-4 hover:underline">
                    {t('storeAdmin.sharing.tryLink', { number: saved })} <ExternalLinkIcon className="size-3.5" aria-hidden />
                    <span className="sr-only">{t('storeAdmin.sharing.newTab')}</span>
                  </a>
                </PageItem>
              )}
            </form>
          )}
        </PageItem>

        <PageItem id="whatsapp_order_button">
          {(words, help) => (
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <Switch
                  id={`${id}-order`}
                  checked={values.whatsapp_order_button}
                  disabled={busy}
                  aria-describedby={`${id}-order-help`}
                  onCheckedChange={(on) => toggle('whatsapp_order_button', on, on ? t('storeAdmin.sharing.orderOn') : t('storeAdmin.sharing.orderOff'))}
                />
                <Label htmlFor={`${id}-order`}>{words(t('storeAdmin.sharing.orderLabel'))}</Label>
              </div>
              <p id={`${id}-order-help`} className="text-sm text-muted-foreground">
                {help(t('storeAdmin.sharing.orderHelp'))} {needsNumber}
              </p>
            </div>
          )}
        </PageItem>

        <PageItem id="whatsapp_chat_button">
          {(words, help) => (
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <Switch
                  id={`${id}-chat`}
                  checked={values.whatsapp_chat_button}
                  disabled={busy}
                  aria-describedby={`${id}-chat-help`}
                  onCheckedChange={(on) => toggle('whatsapp_chat_button', on, on ? t('storeAdmin.sharing.chatOn') : t('storeAdmin.sharing.chatOff'))}
                />
                <Label htmlFor={`${id}-chat`}>{words(t('storeAdmin.sharing.chatLabel'))}</Label>
              </div>
              <p id={`${id}-chat-help`} className="text-sm text-muted-foreground">
                {help(t('storeAdmin.sharing.chatHelp'))} {needsNumber}
              </p>
            </div>
          )}
        </PageItem>
        {toggleError && <p role="alert" className="text-sm text-destructive">{toggleError}</p>}
      </PageFields>
    </Card>
  )
}
