import { useState, type FormEvent } from 'react'
import { KeyRoundIcon, Loader2Icon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { PageItem, PageItems } from '@/components/common/page-part'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useCurrentUserQuery } from '@/features/auth/api'
import { hasPin, PIN_MAX, pinError, useRemovePinMutation, useSetPinMutation } from '@/features/profile/pin'
import { ApiError } from '@/lib/api/client'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

type Errors = { current_password?: string; pin?: string; pin_confirmation?: string; form?: string }

const DIALOG_CLASS = 'max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-md'

const PIN_INPUT_PROPS = {
  type: 'password',
  inputMode: 'numeric',
  autoComplete: 'off',
  maxLength: PIN_MAX,
  className: 'font-mono tracking-widest',
} as const

/** Wrong password, PIN rules or anything else, onto the dialog's fields. */
function toErrors(error: unknown): Errors {
  if (error instanceof ApiError && error.code === 'INVALID_PASSWORD') return { current_password: errorMessage(error) }
  if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
    const fields = error.fieldErrors
    const mapped = { current_password: fields.current_password?.[0], pin: fields.pin?.[0] }
    return mapped.current_password || mapped.pin ? mapped : { form: errorMessage(error) }
  }
  return { form: errorMessage(error) }
}

function FormAlert({ message }: { message?: string }) {
  return message ? (
    <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{message}</p>
  ) : null
}

function SetPinDialog({ change, onClose }: { change: boolean; onClose: () => void }) {
  const t = useT()
  const save = useSetPinMutation()
  const [password, setPassword] = useState('')
  const [pin, setPin] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const digitsOnly = (value: string) => value.replace(/\D/g, '').slice(0, PIN_MAX)

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    const next: Errors = {
      current_password: password ? undefined : t('auth.twoFactor.enterPassword'),
      pin: pinError(pin) ?? undefined,
      pin_confirmation: !pinError(pin) && confirm !== pin ? t('profile.pin.mismatch') : undefined,
    }
    setErrors(next)
    if (next.current_password || next.pin || next.pin_confirmation) return
    save.mutate(
      { current_password: password, pin },
      {
        onSuccess: () => {
          toast.success(change ? t('profile.pin.changed') : t('profile.pin.saved'))
          onClose()
        },
        onError: (e) => setErrors(toErrors(e)),
      },
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={DIALOG_CLASS} onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{change ? t('profile.pin.changeTitle') : t('profile.pin.setTitle')}</DialogTitle>
          <DialogDescription>{t('profile.pin.rules')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <FormAlert message={errors.form} />
          <FormField label={t('profile.password.current')} error={errors.current_password}>
            <Input type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
          </FormField>
          <FormField label={t('profile.pin.new')} error={errors.pin}>
            <Input {...PIN_INPUT_PROPS} value={pin} onChange={(e) => setPin(digitsOnly(e.target.value))} />
          </FormField>
          <FormField label={t('profile.pin.confirm')} error={errors.pin_confirmation}>
            <Input {...PIN_INPUT_PROPS} value={confirm} onChange={(e) => setConfirm(digitsOnly(e.target.value))} />
          </FormField>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {change ? t('profile.pin.change') : t('profile.pin.setPin')}
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function RemovePinDialog({ onClose }: { onClose: () => void }) {
  const t = useT()
  const remove = useRemovePinMutation()
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<Errors>({})

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!password) {
      setErrors({ current_password: t('auth.twoFactor.enterPassword') })
      return
    }
    setErrors({})
    remove.mutate(
      { current_password: password },
      {
        onSuccess: () => {
          toast.success(t('profile.pin.removed'))
          onClose()
        },
        onError: (e) => setErrors(toErrors(e)),
      },
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={DIALOG_CLASS} onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t('profile.pin.removeTitle')}</DialogTitle>
          <DialogDescription>{t('profile.pin.removeText')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <FormAlert message={errors.form} />
          <FormField label={t('profile.password.current')} error={errors.current_password}>
            <Input type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
          </FormField>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="destructive" disabled={remove.isPending}>
              {remove.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {t('profile.pin.remove')}
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Profile → "Till PIN" (POS1a): set, change or remove the PIN used at till devices. */
export function TillPinCard() {
  const t = useT()
  const { data: me } = useCurrentUserQuery()
  const [open, setOpen] = useState<'set' | 'remove' | null>(null)
  const pinSet = hasPin(me)
  const twoFactor = me?.two_factor?.enabled === true || me?.two_factor?.required === true
  const close = () => setOpen(null)

  return (
    <Card>
      <CardHeader>
        <PageItem id="heading">
          {(words) => (
            <CardTitle className="flex flex-wrap items-center gap-2">
              {words(t('profile.pin.title'))}
              {pinSet ? <Badge variant="success">{t('profile.pin.set')}</Badge> : <Badge variant="outline">{t('profile.pin.notSet')}</Badge>}
            </CardTitle>
          )}
        </PageItem>
        <PageItem id="intro">{(words) => <CardDescription>{words(t('profile.pin.description'))}</CardDescription>}</PageItem>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {twoFactor && (
          <p className="text-sm text-muted-foreground">{t('profile.pin.twoFactorNote')}</p>
        )}
        <PageItems className="flex flex-wrap gap-2">
          {pinSet ? (
            <PageItem id="change">
              {(words) => (
                <Button variant="outline" onClick={() => setOpen('set')}>
                  <KeyRoundIcon data-icon="inline-start" /> {words(t('profile.pin.change'))}
                </Button>
              )}
            </PageItem>
          ) : (
            <PageItem id="set">
              {(words) => (
                <Button onClick={() => setOpen('set')}>
                  <KeyRoundIcon data-icon="inline-start" /> {words(t('profile.pin.setPin'))}
                </Button>
              )}
            </PageItem>
          )}
          {pinSet && (
            <PageItem id="remove">
              {(words) => (
                <Button variant="outline" onClick={() => setOpen('remove')}>
                  <Trash2Icon data-icon="inline-start" /> {words(t('profile.pin.remove'))}
                </Button>
              )}
            </PageItem>
          )}
        </PageItems>
      </CardContent>
      {open === 'set' && <SetPinDialog change={pinSet} onClose={close} />}
      {open === 'remove' && <RemovePinDialog onClose={close} />}
    </Card>
  )
}
