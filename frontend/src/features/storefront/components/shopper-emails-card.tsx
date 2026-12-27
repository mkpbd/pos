import { useId, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem } from '@/components/common/page-part'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useCartReminderSummaryQuery, useSaveStorefrontSettingsMutation, type StorefrontSettings } from '@/features/storefront/api'
import { fieldErrorMap } from '@/lib/forms'
import type { AdminMessageKey } from '@/i18n/types'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { useReportDirty } from '@/lib/dirty-parts'

type Toggle = 'cart_reminders' | 'email_shipped' | 'email_delivered'

const SAVED: Record<Toggle, [on: AdminMessageKey, off: AdminMessageKey]> = {
  cart_reminders: ['storeAdmin.shopperEmails.cartOn', 'storeAdmin.shopperEmails.cartOff'],
  email_shipped: ['storeAdmin.shopperEmails.shippedOn', 'storeAdmin.shopperEmails.shippedOff'],
  email_delivered: ['storeAdmin.shopperEmails.deliveredOn', 'storeAdmin.shopperEmails.deliveredOff'],
}

/**
 * BD2b: reminders of a cart a signed-in shopper left (e-mail, or SMS without an address) and the
 * shipped / delivered e-mails. Each part shows only when the server has its setting.
 */
export function ShopperEmailsCard({ settings, canManage }: { settings: StorefrontSettings; canManage: boolean }) {
  const id = useId()
  const t = useT()
  const save = useSaveStorefrontSettingsMutation()
  const hasReminders = settings.cart_reminders !== undefined
  const hasEmails = settings.email_shipped !== undefined || settings.email_delivered !== undefined
  const summary = useCartReminderSummaryQuery(hasReminders)
  const current = String(settings.cart_reminder_after_hours ?? 3)
  const [hours, setHours] = useState(current)
  useReportDirty('cart-reminder-hours', hours.trim() !== current)
  const [error, setError] = useState<string | null>(null)
  const disabled = !canManage || save.isPending

  if (!hasReminders && !hasEmails) return null

  const toggle = (key: Toggle, on: boolean) =>
    save.mutate({ [key]: on }, { onSuccess: (s) => toast.success(t(SAVED[key][(s[key] ?? on) ? 0 : 1])), onError: (e) => toast.error(errorMessage(e)) })

  const saveHours = (e: FormEvent) => {
    e.preventDefault()
    const value = Number(hours)
    if (!/^\d{1,2}$/.test(hours.trim()) || value < 1 || value > 72) {
      setError(t('storeAdmin.shopperEmails.hoursCheck'))
      return
    }
    setError(null)
    save.mutate(
      { cart_reminder_after_hours: value },
      {
        onSuccess: (s) => {
          setHours(String(s.cart_reminder_after_hours ?? value))
          toast.success(t('storeAdmin.shopperEmails.delaySaved'))
        },
        onError: (err) => setError(fieldErrorMap(err).cart_reminder_after_hours ?? errorMessage(err)),
      },
    )
  }

  return (
    <Card data-testid="shopper-emails-card">
      <CardHead title={t('storeAdmin.shopperEmails.title')} description={t('storeAdmin.shopperEmails.description')} />
      <PageFields as={CardContent} className="flex flex-col gap-4">
        {hasReminders && (
          <>
            <PageItem id="cart_reminders">
              {(words) => (
                <div className="flex items-center gap-2">
                  <Switch id={`${id}-cart`} checked={settings.cart_reminders === true} disabled={disabled} onCheckedChange={(on) => toggle('cart_reminders', on)} />
                  <Label htmlFor={`${id}-cart`}>{words(t('storeAdmin.shopperEmails.remind'))}</Label>
                </div>
              )}
            </PageItem>
            <PageItem id="cart_reminder_after_hours">
              {(words, help) => (
                <form onSubmit={saveHours} noValidate className="flex flex-wrap items-end gap-3">
                  <FormField label={words(t('storeAdmin.shopperEmails.delay'))} error={error ?? undefined} hint={help(t('storeAdmin.shopperEmails.delayHint'))} className="w-56">
                    <Input inputMode="numeric" value={hours} disabled={!canManage} onChange={(e) => setHours(e.target.value)} />
                  </FormField>
                  {canManage && (
                    <PageItem id="save_delay">
                      {(own) => (
                        <Button type="submit" variant="outline" disabled={save.isPending || hours.trim() === current}>
                          {own(t('storeAdmin.shopperEmails.saveDelay'))}
                        </Button>
                      )}
                    </PageItem>
                  )}
                </form>
              )}
            </PageItem>
            {summary.data && (
              <PageItem id="summary">
                <p className="text-sm text-muted-foreground" data-testid="cart-reminder-summary">
                  {t('storeAdmin.shopperEmails.summary', { sent: summary.data.sent_30d, ordered: summary.data.ordered_30d })}
                </p>
              </PageItem>
            )}
          </>
        )}
        {settings.email_shipped !== undefined && (
          <PageItem id="email_shipped">
            {(words) => (
              <div className="flex items-center gap-2">
                <Switch id={`${id}-shipped`} checked={settings.email_shipped} disabled={disabled} onCheckedChange={(on) => toggle('email_shipped', on)} />
                <Label htmlFor={`${id}-shipped`}>{words(t('storeAdmin.shopperEmails.shipped'))}</Label>
              </div>
            )}
          </PageItem>
        )}
        {settings.email_delivered !== undefined && (
          <PageItem id="email_delivered">
            {(words) => (
              <div className="flex items-center gap-2">
                <Switch id={`${id}-delivered`} checked={settings.email_delivered} disabled={disabled} onCheckedChange={(on) => toggle('email_delivered', on)} />
                <Label htmlFor={`${id}-delivered`}>{words(t('storeAdmin.shopperEmails.delivered'))}</Label>
              </div>
            )}
          </PageItem>
        )}
      </PageFields>
    </Card>
  )
}
