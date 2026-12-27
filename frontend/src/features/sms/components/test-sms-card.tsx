import { useId, useState, type FormEvent } from 'react'
import { Loader2Icon, SendIcon } from 'lucide-react'
import { CardHead } from '@/components/common/card-head'
import { PageItem } from '@/components/common/page-part'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useSendTestSmsMutation, type SmsSettings, type SmsTestResult } from '@/features/sms/api'
import { analyzeSms, describeSms } from '@/features/sms/sms-text'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { BD_MOBILE, normalizeBdPhone } from '@/storefront/account/schemas'

const MAX_MESSAGE = 480

/** SMS → Send a test SMS (sms.manage): sends synchronously and shows the provider's answer. */
export function TestSmsCard({ settings }: { settings: SmsSettings }) {
  const id = useId()
  const t = useT()
  const send = useSendTestSmsMutation()
  const [phone, setPhone] = useState('')
  const [message, setMessage] = useState('')
  const [phoneError, setPhoneError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [result, setResult] = useState<SmsTestResult | null>(null)

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    const normalized = normalizeBdPhone(phone.trim())
    if (!BD_MOBILE.test(normalized)) {
      setPhoneError(t('sms.test.phoneInvalid'))
      return
    }
    setPhoneError(null)
    setFormError(null)
    setResult(null)
    send.mutate(
      { phone: normalized, ...(message.trim() !== '' ? { message: message.trim() } : {}) },
      {
        onSuccess: setResult,
        onError: (error) => {
          if (error instanceof ApiError && error.code === 'SMS_UNAVAILABLE') setFormError(t('sms.test.unavailable'))
          else if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
            setPhoneError(error.fieldErrors.phone?.[0] ?? null)
            setFormError(error.fieldErrors.message?.[0] ?? (error.fieldErrors.phone ? null : errorMessage(error)))
          } else if (error instanceof ApiError && error.status === 429) setFormError(t('sms.test.tooMany'))
          else setFormError(error instanceof Error ? errorMessage(error) : t('sms.test.failed'))
        },
      },
    )
  }

  return (
    <Card>
      <CardHead h2 title={t('sms.test.title')} description={t('sms.test.description')} />
      <CardContent>
        <form noValidate onSubmit={onSubmit} aria-label={t('sms.test.title')} className="flex flex-col gap-4">
          {!settings.ready && (
            <p role="note" className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
              {t('sms.test.notReady')}
            </p>
          )}
          <PageItem id="phone">
          {(words) => (
          <div className="flex flex-col gap-1.5 sm:max-w-xs">
            <Label htmlFor={`${id}-phone`}>{words(t('sms.test.phone'))}</Label>
            <Input
              id={`${id}-phone`}
              type="tel"
              inputMode="tel"
              autoComplete="off"
              placeholder="01712345678"
              value={phone}
              aria-invalid={phoneError ? true : undefined}
              aria-describedby={phoneError ? `${id}-phone-error` : undefined}
              onChange={(e) => setPhone(e.target.value)}
            />
            {phoneError && <p id={`${id}-phone-error`} className="text-sm text-destructive">{phoneError}</p>}
          </div>
          )}
          </PageItem>
          <PageItem id="message">
          {(words) => (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-message`}>{words(t('sms.test.message'))}</Label>
            <Textarea
              id={`${id}-message`}
              rows={2}
              maxLength={MAX_MESSAGE}
              placeholder={t('sms.test.messagePlaceholder')}
              value={message}
              aria-describedby={`${id}-message-count`}
              onChange={(e) => setMessage(e.target.value)}
            />
            <p id={`${id}-message-count`} className="text-xs text-muted-foreground" data-testid="sms-test-counter">
              {message.trim() === '' ? t('sms.test.messageEmpty') : describeSms(analyzeSms(message))}
            </p>
          </div>
          )}
          </PageItem>
          {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
          <div className="flex justify-end">
            <PageItem id="send">
              {(words) => (
                <Button type="submit" disabled={send.isPending || !settings.ready}>
                  {send.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <SendIcon data-icon="inline-start" />}
                  {words(t('sms.test.send'))}
                </Button>
              )}
            </PageItem>
          </div>
          {result && <TestResult result={result} />}
        </form>
      </CardContent>
    </Card>
  )
}

function TestResult({ result }: { result: SmsTestResult }) {
  const t = useT()
  return (
    <section aria-label={t('sms.test.result')} className="flex flex-col gap-2 rounded-md border p-3 text-sm" aria-live="polite">
      <div className="flex flex-wrap items-center gap-2">
        {result.status === 'sent' ? <Badge variant="success">{t('sms.status.sent')}</Badge> : <Badge variant="destructive">{t('sms.status.failed')}</Badge>}
        <span className="text-muted-foreground">
          {result.segments} SMS · {t(result.encoding === 'gsm' ? 'sms.encoding.gsm' : 'sms.encoding.unicode')}
        </span>
      </div>
      {result.error && <p className="text-destructive">{result.error}</p>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted-foreground">{t('sms.test.providerStatus')}</dt>
        <dd className="font-mono">{result.provider_status ?? '—'}</dd>
        <dt className="text-muted-foreground">{t('sms.test.providerResponse')}</dt>
        <dd className="font-mono text-xs break-all whitespace-pre-wrap">{result.provider_response || '—'}</dd>
      </dl>
    </section>
  )
}
