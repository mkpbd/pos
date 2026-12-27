import { useId, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { InDesignOrder, PageItem } from '@/components/common/page-part'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { Help, Words } from '@/components/common/page-part-context'
import { useCan } from '@/features/auth/use-auth'
import {
  useSaveStorefrontSettingsMutation,
  type CheckoutEmailMode,
  type CheckoutFieldLabels,
  type CheckoutLabelField,
  type CheckoutPhoneVerification,
  type StorefrontSettings,
} from '@/features/storefront/api'
import { CheckoutCustomFieldsEditor } from '@/features/storefront/components/checkout-custom-fields'
import { ApiError } from '@/lib/api/client'
import { errorMessage } from '@/i18n/api-errors'
import { useReportDirty } from '@/lib/dirty-parts'
import { fieldErrorMap } from '@/lib/forms'
import type { AdminMessageKey } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'

/**
 * CF2: every checkout field the store controls, in one place — which standard fields are asked
 * (Settings → Checkout and the page builder's checkout section show this same panel), what they
 * are called, and the store's own fields. All of it is store settings: it applies at once.
 */
export function CheckoutFieldsPanel({ settings, canManage }: { settings: StorefrontSettings; canManage: boolean }) {
  return (
    <div className="@container flex flex-col gap-4" data-testid="checkout-fields-panel">
      <CheckoutContactFields settings={settings} canManage={canManage} />
      <CheckoutAddressFields settings={settings} canManage={canManage} />
      {/* Keyed by the saved names / list, so each form starts over after a save. */}
      <PageItem id="field_names">
        {(words, help) => <CheckoutFieldNames key={JSON.stringify(settings.checkout_field_labels ?? {})} settings={settings} canManage={canManage} words={words} help={help} />}
      </PageItem>
      <PageItem id="custom_fields">
        {(words, help) => <CheckoutCustomFieldsEditor key={JSON.stringify(settings.checkout_custom_fields ?? [])} settings={settings} canManage={canManage} words={words} help={help} />}
      </PageItem>
    </div>
  )
}

const EMAIL_MODES: CheckoutEmailMode[] = ['required', 'optional', 'hidden']
const VERIFICATION_MODES: CheckoutPhoneVerification[] = ['off', 'cod', 'all']

/** BD1a: the e-mail field at checkout and checking the mobile number with an SMS code. */
export function CheckoutContactFields({ settings, canManage }: { settings: StorefrontSettings; canManage: boolean }) {
  const id = useId()
  const t = useT()
  const can = useCan()
  const save = useSaveStorefrontSettingsMutation()
  const [error, setError] = useState<{ smsNotReady: boolean; message: string } | null>(null)
  const email = settings.checkout_email ?? 'optional'
  const verification = settings.checkout_phone_verification ?? 'off'
  const otpReady = settings.otp_ready === true
  const smsLink = can('sms.view') ? (
    <Link to="/settings/sms" className="text-primary underline-offset-4 hover:underline">{t('storeAdmin.checkout.setUpSms')}</Link>
  ) : (
    t('storeAdmin.checkout.askAdmin')
  )

  const change = (input: { checkout_email: CheckoutEmailMode } | { checkout_phone_verification: CheckoutPhoneVerification }) => {
    setError(null)
    save.mutate(input, {
      onSuccess: () => toast.success(t('storeAdmin.checkout.saved')),
      onError: (e) => {
        if (e instanceof ApiError && e.code === 'SMS_NOT_READY') setError({ smsNotReady: true, message: t('storeAdmin.checkout.smsNotReady') })
        else {
          const map = fieldErrorMap(e)
          setError({ smsNotReady: false, message: map.checkout_email ?? map.checkout_phone_verification ?? map.form ?? errorMessage(e) })
        }
      },
    })
  }

  return (
    <div className="grid gap-4 @lg:grid-cols-2">
      <PageItem id="checkout_email">
        {(words) => (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-email`}>{words(t('storeAdmin.checkout.email'))}</Label>
            <Select value={email} onValueChange={(v) => change({ checkout_email: v as CheckoutEmailMode })} disabled={!canManage || save.isPending}>
              <SelectTrigger id={`${id}-email`} className="w-full" aria-describedby={`${id}-email-hint`}><SelectValue /></SelectTrigger>
              <SelectContent>
                {EMAIL_MODES.map((m) => <SelectItem key={m} value={m}>{t(`storeAdmin.checkout.email.${m}`)}</SelectItem>)}
              </SelectContent>
            </Select>
            <p id={`${id}-email-hint`} className="text-sm text-muted-foreground">{t(`storeAdmin.checkout.emailHint.${email}`)}</p>
          </div>
        )}
      </PageItem>
      <PageItem id="checkout_phone_verification">
        {(words) => (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-verify`}>{words(t('storeAdmin.checkout.verify'))}</Label>
            <Select
              value={verification}
              onValueChange={(v) => change({ checkout_phone_verification: v as CheckoutPhoneVerification })}
              // Without SMS codes only "Off" can be chosen (a saved mode can still be switched off).
              disabled={!canManage || save.isPending || (!otpReady && verification === 'off')}
            >
              <SelectTrigger id={`${id}-verify`} className="w-full" aria-describedby={`${id}-verify-hint`}><SelectValue /></SelectTrigger>
              <SelectContent>
                {VERIFICATION_MODES.map((m) => <SelectItem key={m} value={m} disabled={m !== 'off' && !otpReady}>{t(`storeAdmin.checkout.verify.${m}`)}</SelectItem>)}
              </SelectContent>
            </Select>
            <p id={`${id}-verify-hint`} className="text-sm text-muted-foreground">
              {otpReady ? t(`storeAdmin.checkout.verifyHint.${verification}`) : <>{t('storeAdmin.checkout.needsSms')} {smsLink}</>}
            </p>
          </div>
        )}
      </PageItem>
      {error && (
        <p role="alert" className="text-sm text-destructive @lg:col-span-2">
          {error.message} {error.smsNotReady && smsLink}
        </p>
      )}
    </div>
  )
}

type AddressSetting = 'checkout_division' | 'checkout_postcode' | 'checkout_area' | 'checkout_notes'

type AddressMode = { value: string; label: AdminMessageKey; hint: AdminMessageKey }

/** TH1: the address fields shown at checkout, each with its choices (first entry = default). */
const ADDRESS_SETTINGS: { key: AddressSetting; label: AdminMessageKey; modes: AddressMode[] }[] = [
  {
    key: 'checkout_division',
    label: 'storeAdmin.checkout.division',
    modes: [
      { value: 'optional', label: 'storeAdmin.checkout.division.optional', hint: 'storeAdmin.checkout.divisionHint.optional' },
      { value: 'required', label: 'storeAdmin.checkout.division.required', hint: 'storeAdmin.checkout.divisionHint.required' },
      { value: 'hidden', label: 'storeAdmin.checkout.division.hidden', hint: 'storeAdmin.checkout.divisionHint.hidden' },
    ],
  },
  {
    key: 'checkout_area',
    label: 'storeAdmin.checkout.area',
    modes: [
      { value: 'list', label: 'storeAdmin.checkout.area.list', hint: 'storeAdmin.checkout.areaHint.list' },
      { value: 'text', label: 'storeAdmin.checkout.area.text', hint: 'storeAdmin.checkout.areaHint.text' },
    ],
  },
  {
    key: 'checkout_postcode',
    label: 'storeAdmin.checkout.postcode',
    modes: [
      { value: 'optional', label: 'storeAdmin.checkout.postcode.optional', hint: 'storeAdmin.checkout.postcodeHint.optional' },
      { value: 'hidden', label: 'storeAdmin.checkout.postcode.hidden', hint: 'storeAdmin.checkout.postcodeHint.hidden' },
    ],
  },
  {
    // CF2: the delivery note can be left out of the checkout.
    key: 'checkout_notes',
    label: 'storeAdmin.checkout.notes',
    modes: [
      { value: 'optional', label: 'storeAdmin.checkout.notes.optional', hint: 'storeAdmin.checkout.notesHint.optional' },
      { value: 'hidden', label: 'storeAdmin.checkout.notes.hidden', hint: 'storeAdmin.checkout.notesHint.hidden' },
    ],
  },
]

/** TH1: division, thana and postcode fields of the checkout address; CF2: and the delivery note. */
export function CheckoutAddressFields({ settings, canManage }: { settings: StorefrontSettings; canManage: boolean }) {
  const id = useId()
  const t = useT()
  const save = useSaveStorefrontSettingsMutation()
  const [error, setError] = useState<string | null>(null)

  const change = (key: AddressSetting, value: string) => {
    setError(null)
    save.mutate({ [key]: value } as Partial<Pick<StorefrontSettings, AddressSetting>>, {
      onSuccess: () => toast.success(t('storeAdmin.checkout.saved')),
      onError: (e) => {
        const map = fieldErrorMap(e)
        setError(map[key] ?? map.form ?? errorMessage(e))
      },
    })
  }

  return (
    <div className="grid gap-4 @lg:grid-cols-2">
      <InDesignOrder>
        {ADDRESS_SETTINGS.map(({ key, label, modes }) => {
          const current = modes.find((m) => m.value === settings[key]) ?? modes[0]!
          return (
            <PageItem key={key} id={key}>
              {(words) => (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${id}-${key}`}>{words(t(label))}</Label>
                  <Select value={current.value} onValueChange={(v) => change(key, v)} disabled={!canManage || save.isPending}>
                    <SelectTrigger id={`${id}-${key}`} className="w-full" aria-describedby={`${id}-${key}-hint`}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {modes.map((m) => <SelectItem key={m.value} value={m.value}>{t(m.label)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <p id={`${id}-${key}-hint`} className="text-sm text-muted-foreground">{t(current.hint)}</p>
                </div>
              )}
            </PageItem>
          )
        })}
      </InDesignOrder>
      {error && <p role="alert" className="text-sm text-destructive @lg:col-span-2">{error}</p>}
    </div>
  )
}

/** As the server allows (CheckoutFieldLabels). */
const NAME_MAX = 60

/** CF2: the standard fields a store can rename; `asked` = not switched off above. */
const NAMED_FIELDS: { field: CheckoutLabelField; name: AdminMessageKey; asked: (s: StorefrontSettings) => boolean }[] = [
  { field: 'name', name: 'storeAdmin.checkout.names.field.name', asked: () => true },
  { field: 'phone', name: 'storeAdmin.checkout.names.field.phone', asked: () => true },
  { field: 'email', name: 'storeAdmin.checkout.names.field.email', asked: (s) => (s.checkout_email ?? 'optional') !== 'hidden' },
  { field: 'recipient_name', name: 'storeAdmin.checkout.names.field.recipient_name', asked: () => true },
  { field: 'recipient_phone', name: 'storeAdmin.checkout.names.field.recipient_phone', asked: () => true },
  { field: 'division', name: 'storeAdmin.checkout.names.field.division', asked: (s) => (s.checkout_division ?? 'optional') !== 'hidden' },
  { field: 'district', name: 'storeAdmin.checkout.names.field.district', asked: () => true },
  { field: 'area', name: 'storeAdmin.checkout.names.field.area', asked: () => true },
  { field: 'postcode', name: 'storeAdmin.checkout.names.field.postcode', asked: (s) => (s.checkout_postcode ?? 'optional') !== 'hidden' },
  { field: 'address_line', name: 'storeAdmin.checkout.names.field.address_line', asked: () => true },
  { field: 'notes', name: 'storeAdmin.checkout.names.field.notes', asked: (s) => (s.checkout_notes ?? 'optional') !== 'hidden' },
]

type Names = Record<CheckoutLabelField, { en: string; bn: string }>

const namesOf = (labels: CheckoutFieldLabels | null | undefined): Names =>
  Object.fromEntries(NAMED_FIELDS.map(({ field }) => [field, { en: labels?.[field]?.en ?? '', bn: labels?.[field]?.bn ?? '' }])) as Names

/** Only the names given, trimmed (the server drops empty ones too). */
const toLabels = (names: Names): CheckoutFieldLabels => {
  const out: CheckoutFieldLabels = {}
  for (const { field } of NAMED_FIELDS) {
    const en = names[field].en.trim()
    const bn = names[field].bn.trim()
    if (en || bn) out[field] = { ...(en ? { en } : {}), ...(bn ? { bn } : {}) }
  }
  return out
}

/**
 * CF2: the store's own names for the standard checkout fields, in English and Bangla; an empty
 * name keeps the standard one. A field switched off above says so (its name is kept for later).
 */
function CheckoutFieldNames({ settings, canManage, words, help }: { settings: StorefrontSettings; canManage: boolean; words: Words; help: Help }) {
  const t = useT()
  const id = useId()
  const save = useSaveStorefrontSettingsMutation()
  const [saved] = useState(() => JSON.stringify(toLabels(namesOf(settings.checkout_field_labels))))
  const [names, setNames] = useState(() => namesOf(settings.checkout_field_labels))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const dirty = JSON.stringify(toLabels(names)) !== saved
  useReportDirty('checkout-field-names', dirty)

  const update = (field: CheckoutLabelField, change: Partial<{ en: string; bn: string }>) => setNames((all) => ({ ...all, [field]: { ...all[field], ...change } }))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setErrors({})
    const labels = toLabels(names)
    save.mutate(
      { checkout_field_labels: Object.keys(labels).length > 0 ? labels : null },
      {
        onSuccess: () => toast.success(t('storeAdmin.checkout.names.saved')),
        onError: (err) => setErrors(fieldErrorMap(err)),
      },
    )
  }

  const general = errors.checkout_field_labels ?? errors.form

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3 border-t pt-4" aria-labelledby={`${id}-title`} data-testid="checkout-field-names">
      <div>
        <h3 id={`${id}-title`} className="font-medium">{words(t('storeAdmin.checkout.names.title'))}</h3>
        <p className="text-sm text-muted-foreground">{help(t('storeAdmin.checkout.names.description'))}</p>
      </div>
      <ul className="flex flex-col gap-3">
        {NAMED_FIELDS.map(({ field, name, asked }) => {
          const standard = t(name)
          const off = !asked(settings)
          const error = errors[`checkout_field_labels.${field}.en`] ?? errors[`checkout_field_labels.${field}.bn`] ?? errors[`checkout_field_labels.${field}`]
          return (
            <li key={field} className="grid gap-2 rounded-md border p-3 @lg:grid-cols-[10rem_1fr_1fr] @lg:items-center" aria-label={standard}>
              <div className="flex flex-col">
                <span className="text-sm font-medium">{standard}</span>
                <span className="text-xs text-muted-foreground">{off ? t('storeAdmin.checkout.names.off') : t('storeAdmin.checkout.names.on')}</span>
              </div>
              <Input
                id={`${id}-${field}-en`}
                value={names[field].en}
                maxLength={NAME_MAX}
                placeholder={standard}
                aria-label={t('storeAdmin.checkout.names.english', { name: standard })}
                aria-invalid={error ? true : undefined}
                disabled={!canManage}
                onChange={(e) => update(field, { en: e.target.value })}
              />
              <Input
                id={`${id}-${field}-bn`}
                value={names[field].bn}
                maxLength={NAME_MAX}
                lang="bn"
                placeholder={t('storeAdmin.checkout.names.banglaPlaceholder')}
                aria-label={t('storeAdmin.checkout.names.bangla', { name: standard })}
                aria-invalid={error ? true : undefined}
                disabled={!canManage}
                onChange={(e) => update(field, { bn: e.target.value })}
              />
              {error && <p role="alert" className="text-sm text-destructive @lg:col-span-3">{error}</p>}
            </li>
          )
        })}
      </ul>
      {general && <p role="alert" className="text-sm text-destructive">{general}</p>}
      {canManage && (
        <div>
          <PageItem id="save_names">{(own) => <Button type="submit" disabled={save.isPending || !dirty}>{own(t('storeAdmin.checkout.names.save'))}</Button>}</PageItem>
        </div>
      )}
    </form>
  )
}
