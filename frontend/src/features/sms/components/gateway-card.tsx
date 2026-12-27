import { useId, useState, type FormEvent } from 'react'
import { Loader2Icon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageItem, PageItems } from '@/components/common/page-part'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import {
  useSaveSmsSettingsMutation,
  type SmsDriver,
  type SmsHttpBody,
  type SmsHttpMethod,
  type SmsPhoneFormat,
  type SmsSettings,
  type SmsSettingsInput,
} from '@/features/sms/api'
import type { AdminTranslate } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { useReportDirty } from '@/lib/dirty-parts'
import { fieldErrorMap } from '@/lib/forms'

export const MAX_EXTRA_PARAMS = 10
const PARAM_NAME = /^[A-Za-z0-9_.\-[\]]{1,40}$/
const DRIVERS: SmsDriver[] = ['log', 'http']

const PHONE_FORMATS: { value: SmsPhoneFormat; example: string }[] = [
  { value: 'local', example: '01712345678' },
  { value: '880', example: '8801712345678' },
  { value: 'plus880', example: '+8801712345678' },
]

type ExtraRow = { id: number; key: string; value: string }

type Draft = {
  is_enabled: boolean
  driver: SmsDriver
  http_url: string
  http_method: SmsHttpMethod
  http_body: SmsHttpBody
  param_to: string
  param_message: string
  param_sender: string
  param_api_key: string
  sender_id: string
  extra: ExtraRow[]
  success_contains: string
  phone_format: SmsPhoneFormat
  monthly_limit: string
}

type ErrorKey = 'http_url' | 'param_to' | 'param_message' | 'param_sender' | 'param_api_key' | 'api_key' | 'sender_id' | 'extra_params' | 'success_contains' | 'monthly_limit' | 'form'
type Errors = Partial<Record<ErrorKey, string>>
const ERROR_KEYS: ErrorKey[] = ['http_url', 'param_to', 'param_message', 'param_sender', 'param_api_key', 'api_key', 'sender_id', 'extra_params', 'success_contains', 'monthly_limit']

let rowId = 0
const toDraft = (s: SmsSettings): Draft => ({
  is_enabled: s.is_enabled,
  driver: s.driver,
  http_url: s.http_url ?? '',
  http_method: s.http_method,
  http_body: s.http_body,
  param_to: s.param_to,
  param_message: s.param_message,
  param_sender: s.param_sender ?? '',
  param_api_key: s.param_api_key ?? '',
  sender_id: s.sender_id ?? '',
  extra: Object.entries(s.extra_params).map(([key, value]) => ({ id: ++rowId, key, value })),
  success_contains: s.success_contains ?? '',
  phone_format: s.phone_format,
  monthly_limit: s.monthly_limit === null ? '' : String(s.monthly_limit),
})

const extraObject = (rows: ExtraRow[]): Record<string, string> =>
  Object.fromEntries(rows.filter((r) => r.key.trim() !== '' || r.value.trim() !== '').map((r) => [r.key.trim(), r.value.trim()]))
const sameObject = (a: Record<string, string>, b: Record<string, string>) => {
  const ka = Object.keys(a).sort()
  const kb = Object.keys(b).sort()
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k])
}
const orNull = (v: string) => (v.trim() === '' ? null : v.trim())

/** The changed fields only; the API key only when a new one was typed. */
function changes(draft: Draft, s: SmsSettings, apiKey: string): SmsSettingsInput {
  const input: SmsSettingsInput = {}
  if (draft.is_enabled !== s.is_enabled) input.is_enabled = draft.is_enabled
  if (draft.driver !== s.driver) input.driver = draft.driver
  if (orNull(draft.http_url) !== s.http_url) input.http_url = orNull(draft.http_url)
  if (draft.http_method !== s.http_method) input.http_method = draft.http_method
  if (draft.http_body !== s.http_body) input.http_body = draft.http_body
  if (draft.param_to.trim() !== s.param_to) input.param_to = draft.param_to.trim()
  if (draft.param_message.trim() !== s.param_message) input.param_message = draft.param_message.trim()
  if (orNull(draft.param_sender) !== s.param_sender) input.param_sender = orNull(draft.param_sender)
  if (orNull(draft.param_api_key) !== s.param_api_key) input.param_api_key = orNull(draft.param_api_key)
  if (orNull(draft.sender_id) !== s.sender_id) input.sender_id = orNull(draft.sender_id)
  const extra = extraObject(draft.extra)
  if (!sameObject(extra, s.extra_params)) input.extra_params = extra
  if (orNull(draft.success_contains) !== s.success_contains) input.success_contains = orNull(draft.success_contains)
  if (draft.phone_format !== s.phone_format) input.phone_format = draft.phone_format
  const limit = draft.monthly_limit.trim() === '' ? null : Number(draft.monthly_limit.trim())
  if (limit !== s.monthly_limit) input.monthly_limit = limit
  if (apiKey.trim() !== '') input.api_key = apiKey.trim()
  return input
}

function validate(draft: Draft, t: AdminTranslate): Errors {
  const found: Errors = {}
  const PARAM_HINT = t('sms.validate.paramName')
  const url = draft.http_url.trim()
  if (url !== '') {
    let parsed: URL | null = null
    try {
      parsed = new URL(url)
    } catch {
      parsed = null
    }
    if (!parsed || !['https:', 'http:'].includes(parsed.protocol) || url.length > 500) found.http_url = t('sms.validate.url')
  } else if (draft.driver === 'http' && draft.is_enabled) {
    found.http_url = t('sms.validate.urlRequired')
  }
  if (!PARAM_NAME.test(draft.param_to.trim())) found.param_to = PARAM_HINT
  if (!PARAM_NAME.test(draft.param_message.trim())) found.param_message = PARAM_HINT
  if (draft.param_sender.trim() !== '' && !PARAM_NAME.test(draft.param_sender.trim())) found.param_sender = PARAM_HINT
  if (draft.param_api_key.trim() !== '' && !PARAM_NAME.test(draft.param_api_key.trim())) found.param_api_key = PARAM_HINT
  if (draft.sender_id.trim().length > 20) found.sender_id = t('sms.validate.senderId')
  const rows = draft.extra.filter((r) => r.key.trim() !== '' || r.value.trim() !== '')
  const keys = rows.map((r) => r.key.trim())
  if (rows.length > MAX_EXTRA_PARAMS) found.extra_params = t('sms.validate.extraMax', { max: MAX_EXTRA_PARAMS })
  else if (keys.some((k) => !PARAM_NAME.test(k))) found.extra_params = t('sms.validate.extraName')
  else if (new Set(keys).size !== keys.length) found.extra_params = t('sms.validate.extraUnique')
  else if (rows.some((r) => r.value.trim().length > 255)) found.extra_params = t('sms.validate.extraValue')
  if (draft.success_contains.trim().length > 100) found.success_contains = t('sms.validate.success')
  const limit = draft.monthly_limit.trim()
  if (limit !== '' && (!/^\d+$/.test(limit) || Number(limit) < 1 || Number(limit) > 1_000_000)) found.monthly_limit = t('sms.validate.limit')
  return found
}

/** Whether SMS can go out now, in plain words (from the saved settings). */
export function ReadyState({ settings }: { settings: SmsSettings }) {
  const t = useT()
  const [badge, variant, text] = !settings.ready
    ? ([t('sms.ready.notSending'), 'warning', t(settings.is_enabled ? 'sms.ready.noAddress' : 'sms.ready.off')] as const)
    : settings.driver === 'log'
      ? ([t('sms.ready.testMode'), 'info', t(settings.otp_ready ? 'sms.ready.logWithCodes' : 'sms.ready.logNoCodes')] as const)
      : ([t('sms.ready.sending'), 'success', t(settings.otp_ready ? 'sms.ready.httpWithCodes' : 'sms.ready.httpNoCodes')] as const)
  return (
    <div className="flex flex-col gap-1 rounded-md border p-3 text-sm" data-testid="sms-ready">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={variant}>{badge}</Badge>
        <Badge variant={settings.otp_ready ? 'success' : 'outline'}>{settings.otp_ready ? t('sms.ready.codesYes') : t('sms.ready.codesNo')}</Badge>
      </div>
      <p className="text-muted-foreground">{text}</p>
    </div>
  )
}

/** SMS → Gateway: switch, test mode or an HTTP gateway with its parameter names, write-only API key. */
export function GatewayCard({ settings, canManage }: { settings: SmsSettings; canManage: boolean }) {
  const id = useId()
  const t = useT()
  const save = useSaveSmsSettingsMutation()
  const [draft, setDraft] = useState<Draft>(() => toDraft(settings))
  const [apiKey, setApiKey] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const [removing, setRemoving] = useState(false)

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }))
  const input = changes(draft, settings, apiKey)
  const dirty = Object.keys(input).length > 0
  useReportDirty('gateway', canManage && dirty)
  const http = draft.driver === 'http'

  const onError = (error: unknown) => {
    const map = fieldErrorMap(error)
    const next: Errors = {}
    for (const [key, message] of Object.entries(map)) {
      const root = key.split('.')[0] as ErrorKey
      if (ERROR_KEYS.includes(root)) next[root] ??= message
      else next.form ??= message
    }
    setErrors(next)
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    const found = validate(draft, t)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    save.mutate(input, {
      onSuccess: (saved) => {
        setApiKey('')
        setDraft(toDraft(saved))
        toast.success(saved.ready ? t('sms.gateway.saved') : t('sms.gateway.savedNotReady'))
      },
      onError,
    })
  }

  const removeKey = () =>
    save.mutate(
      { api_key: null },
      {
        onSuccess: () => toast.success(t('sms.gateway.keyRemoved')),
        onError,
        onSettled: () => setRemoving(false),
      },
    )

  const updateRow = (rid: number, patch: Partial<ExtraRow>) => set('extra', draft.extra.map((r) => (r.id === rid ? { ...r, ...patch } : r)))

  return (
    <Card>
      <CardHead h2 title={t('sms.gateway.title')} description={t('sms.gateway.description')} />
      <CardContent className="flex flex-col gap-5">
        <PageItem id="ready"><ReadyState settings={settings} /></PageItem>
        <form noValidate onSubmit={onSubmit} aria-label={t('sms.gateway.form')} className="flex flex-col gap-5">
          <fieldset disabled={!canManage} className="contents">
            <PageItem id="is_enabled">
              {(words, help) => (
                <div className="flex items-start justify-between gap-4">
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`${id}-enabled`}>{words(t('sms.gateway.enabled'))}</Label>
                    <p className="text-sm text-muted-foreground" id={`${id}-enabled-hint`}>
                      {help(t('sms.gateway.enabledHint'))}
                    </p>
                  </div>
                  <Switch id={`${id}-enabled`} checked={draft.is_enabled} disabled={!canManage} onCheckedChange={(on) => set('is_enabled', on)} aria-describedby={`${id}-enabled-hint`} />
                </div>
              )}
            </PageItem>

            <PageItem id="driver">
            {(words) => (
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-1 text-sm font-medium">{words(t('sms.gateway.sendThrough'))}</legend>
              {DRIVERS.map((d) => (
                <div key={d} className="flex items-start gap-2">
                  <input
                    type="radio"
                    name={`${id}-driver`}
                    id={`${id}-driver-${d}`}
                    value={d}
                    checked={draft.driver === d}
                    onChange={() => set('driver', d)}
                    aria-describedby={`${id}-driver-${d}-hint`}
                    className="mt-0.5 size-4 accent-primary"
                  />
                  <div className="flex flex-col">
                    <Label htmlFor={`${id}-driver-${d}`}>{t(`sms.driver.${d}`)}</Label>
                    <span id={`${id}-driver-${d}-hint`} className="text-sm text-muted-foreground">{t(`sms.driver.${d}.hint`)}</span>
                  </div>
                </div>
              ))}
            </fieldset>
            )}
            </PageItem>

            {http && (
              <div className="flex flex-col gap-5 rounded-md border p-4">
                <FormField name="http_url" label={t('sms.gateway.url')} error={errors.http_url} hint={t('sms.gateway.urlHint')}>
                  <Input type="url" inputMode="url" spellCheck={false} autoComplete="off" maxLength={500} value={draft.http_url} onChange={(e) => set('http_url', e.target.value)} />
                </FormField>
                <div className="grid gap-4 sm:grid-cols-2">
                  <PageItem id="http_method">
                    {(words) => (
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor={`${id}-method`}>{words(t('sms.gateway.method'))}</Label>
                        <Select value={draft.http_method} onValueChange={(v) => set('http_method', v as SmsHttpMethod)} disabled={!canManage}>
                          <SelectTrigger id={`${id}-method`} className="w-full"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="POST">POST</SelectItem>
                            <SelectItem value="GET">{t('sms.gateway.methodGet')}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </PageItem>
                  <PageItem id="http_body">
                    {(words) => (
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor={`${id}-body`}>{words(t('sms.gateway.body'))}</Label>
                        <Select value={draft.http_body} onValueChange={(v) => set('http_body', v as SmsHttpBody)} disabled={!canManage || draft.http_method === 'GET'}>
                          <SelectTrigger id={`${id}-body`} className="w-full"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="form">{t('sms.gateway.bodyForm')}</SelectItem>
                            <SelectItem value="json">JSON</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </PageItem>
                </div>

                <fieldset className="flex flex-col gap-3">
                  <legend className="mb-1 text-sm font-medium">{t('sms.gateway.params')}</legend>
                  <p className="text-sm text-muted-foreground">{t('sms.gateway.paramsHint')}</p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField name="param_to" label={t('sms.gateway.paramTo')} error={errors.param_to}>
                      <Input spellCheck={false} autoComplete="off" maxLength={40} value={draft.param_to} onChange={(e) => set('param_to', e.target.value)} />
                    </FormField>
                    <FormField name="param_message" label={t('sms.gateway.paramMessage')} error={errors.param_message}>
                      <Input spellCheck={false} autoComplete="off" maxLength={40} value={draft.param_message} onChange={(e) => set('param_message', e.target.value)} />
                    </FormField>
                    <FormField name="param_sender" label={t('sms.gateway.paramSender')} error={errors.param_sender} hint={t('sms.gateway.paramSenderHint')}>
                      <Input spellCheck={false} autoComplete="off" maxLength={40} value={draft.param_sender} onChange={(e) => set('param_sender', e.target.value)} />
                    </FormField>
                    <FormField name="param_api_key" label={t('sms.gateway.paramApiKey')} error={errors.param_api_key} hint={t('sms.gateway.paramApiKeyHint')}>
                      <Input spellCheck={false} autoComplete="off" maxLength={40} value={draft.param_api_key} onChange={(e) => set('param_api_key', e.target.value)} />
                    </FormField>
                  </div>
                </fieldset>

                <div className="grid gap-4 sm:grid-cols-2">
                  <PageItem id="api_key" stays={!!errors.api_key}>
                  {(words, help) => (
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-2">
                      <Label htmlFor={`${id}-key`}>{words(t('sms.gateway.apiKey'))}</Label>
                      {settings.api_key_set && <Badge variant="success">{t('sms.gateway.apiKeySaved')}</Badge>}
                      {settings.api_key_set && canManage && (
                        <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={() => setRemoving(true)}>
                          {t('sms.gateway.apiKeyRemove')}
                        </Button>
                      )}
                    </div>
                    <Input
                      id={`${id}-key`}
                      type="password"
                      autoComplete="new-password"
                      spellCheck={false}
                      placeholder={settings.api_key_set ? t('sms.gateway.apiKeyReplace') : t('sms.gateway.apiKeyPaste')}
                      value={apiKey}
                      aria-invalid={errors.api_key ? true : undefined}
                      aria-describedby={`${id}-key-help`}
                      onChange={(e) => setApiKey(e.target.value)}
                    />
                    <p id={`${id}-key-help`} className={errors.api_key ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
                      {errors.api_key ?? help(t('sms.gateway.apiKeyHelp'))}
                    </p>
                  </div>
                  )}
                  </PageItem>
                  <FormField name="sender_id" label={t('sms.gateway.senderId')} error={errors.sender_id} hint={t('sms.gateway.senderIdHint')}>
                    <Input spellCheck={false} autoComplete="off" maxLength={20} value={draft.sender_id} onChange={(e) => set('sender_id', e.target.value)} />
                  </FormField>
                </div>

                <PageItem id="phone_format">
                {(words) => (
                <fieldset className="flex flex-col gap-3">
                  <legend className="mb-1 text-sm font-medium">{words(t('sms.gateway.phoneFormat'))}</legend>
                  {PHONE_FORMATS.map((f) => (
                    <div key={f.value} className="flex items-center gap-2">
                      <input
                        type="radio"
                        name={`${id}-phone-format`}
                        id={`${id}-phone-format-${f.value}`}
                        value={f.value}
                        checked={draft.phone_format === f.value}
                        onChange={() => set('phone_format', f.value)}
                        className="size-4 accent-primary"
                      />
                      <Label htmlFor={`${id}-phone-format-${f.value}`}>
                        {t(`sms.phoneFormat.${f.value}`)} <span className="font-mono font-normal text-muted-foreground">{f.example}</span>
                      </Label>
                    </div>
                  ))}
                </fieldset>
                )}
                </PageItem>

                <PageItem id="extra_params" stays={!!errors.extra_params}>
                {(words, help) => (
                <fieldset className="flex flex-col gap-2" aria-describedby={`${id}-extra-help`}>
                  <legend className="mb-1 text-sm font-medium">{words(t('sms.gateway.extra'))}</legend>
                  <p id={`${id}-extra-help`} className={errors.extra_params ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
                    {errors.extra_params ?? help(t('sms.gateway.extraHelp', { max: MAX_EXTRA_PARAMS }))}
                  </p>
                  {draft.extra.map((row, index) => (
                    <div key={row.id} className="flex flex-wrap items-center gap-2">
                      <Input
                        aria-label={t('sms.gateway.extraName', { n: index + 1 })}
                        placeholder={t('sms.gateway.extraNamePlaceholder')}
                        spellCheck={false}
                        maxLength={40}
                        className="w-40 flex-1"
                        value={row.key}
                        onChange={(e) => updateRow(row.id, { key: e.target.value })}
                      />
                      <Input
                        aria-label={t('sms.gateway.extraValue', { n: index + 1 })}
                        placeholder={t('sms.gateway.extraValuePlaceholder')}
                        spellCheck={false}
                        maxLength={255}
                        className="w-40 flex-1"
                        value={row.value}
                        onChange={(e) => updateRow(row.id, { value: e.target.value })}
                      />
                      {canManage && (
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={t('sms.gateway.extraRemove', { n: index + 1 })} onClick={() => set('extra', draft.extra.filter((r) => r.id !== row.id))}>
                          <Trash2Icon />
                        </Button>
                      )}
                    </div>
                  ))}
                  {canManage && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="self-start"
                      disabled={draft.extra.length >= MAX_EXTRA_PARAMS}
                      onClick={() => set('extra', [...draft.extra, { id: ++rowId, key: '', value: '' }])}
                    >
                      <PlusIcon data-icon="inline-start" /> {t('sms.gateway.extraAdd')}
                    </Button>
                  )}
                </fieldset>
                )}
                </PageItem>

                <FormField name="success_contains" label={t('sms.gateway.success')} error={errors.success_contains} hint={t('sms.gateway.successHint')}>
                  <Input spellCheck={false} autoComplete="off" maxLength={100} value={draft.success_contains} onChange={(e) => set('success_contains', e.target.value)} />
                </FormField>
              </div>
            )}

            <FormField name="monthly_limit" label={t('sms.gateway.limit')} error={errors.monthly_limit} hint={t('sms.gateway.limitHint')} className="sm:max-w-xs">
              <Input inputMode="numeric" autoComplete="off" value={draft.monthly_limit} onChange={(e) => set('monthly_limit', e.target.value)} />
            </FormField>
          </fieldset>

          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
          {canManage && (
            <PageItems className="flex flex-wrap justify-end gap-2">
              <PageItem id="discard">
                {(words) => (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!dirty || save.isPending}
                    onClick={() => {
                      setDraft(toDraft(settings))
                      setApiKey('')
                      setErrors({})
                    }}
                  >
                    {words(t('sms.discard'))}
                  </Button>
                )}
              </PageItem>
              <PageItem id="save">
                {(words) => (
                  <Button type="submit" disabled={!dirty || save.isPending}>
                    {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                    {words(t('sms.gateway.save'))}
                  </Button>
                )}
              </PageItem>
            </PageItems>
          )}
        </form>
      </CardContent>

      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={t('sms.gateway.removeTitle')}
        description={t('sms.gateway.removeDescription')}
        confirmLabel={t('sms.gateway.removeConfirm')}
        pending={save.isPending}
        onConfirm={removeKey}
      />
    </Card>
  )
}
