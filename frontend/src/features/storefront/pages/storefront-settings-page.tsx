import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ExternalLinkIcon, Loader2Icon, PlusIcon, StarIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useCan } from '@/features/auth/use-auth'
import { useBranchesQuery } from '@/features/branches/api'
import {
  useAddDomainMutation,
  useMakeDomainPrimaryMutation,
  useRemoveDomainMutation,
  useSaveStorefrontSettingsMutation,
  useSetDomainEntryPathMutation,
  useStorefrontDomainsQuery,
  useStorefrontSettingsQuery,
  type CheckoutEmailMode,
  type CheckoutPhoneVerification,
  type StoreLocale,
  type StorefrontDomain,
  type StorefrontSettings,
} from '@/features/storefront/api'
import type { AdminMessageKey } from '@/i18n/types'
import { CheckoutCustomFieldsEditor } from '@/features/storefront/components/checkout-custom-fields'
import { CodReviewCard } from '@/features/storefront/components/cod-review-card'
import { CodAdvanceCard } from '@/features/storefront/components/cod-advance-card'
import { SharingCard } from '@/features/storefront/components/sharing-card'
import { ShopperEmailsCard } from '@/features/storefront/components/shopper-emails-card'
import { StorefrontHeader } from '@/features/storefront/components/storefront-header'
import { documentPath, useDocumentsQuery } from '@/features/store-builder/api'
import { ApiError } from '@/lib/api/client'
import { fieldErrorMap, handleFormError } from '@/lib/forms'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { say } from '@/i18n/zod-messages'
import { DirtyPartsContext, useDirtyParts, useReportDirty } from '@/lib/dirty-parts'

const schema = z.object({
  site_name: z.string().trim().min(1, say('storeAdmin.settings.required')).max(120),
  meta_description: z.string().trim().max(300),
})
type Values = z.infer<typeof schema>
const FIELDS = ['site_name', 'meta_description'] as const

function StatusCard({ settings, primary, canManage }: { settings: StorefrontSettings; primary: StorefrontDomain | undefined; canManage: boolean }) {
  const t = useT()
  const save = useSaveStorefrontSettingsMutation()

  const toggle = (open: boolean) =>
    save.mutate(
      { is_enabled: open },
      {
        onSuccess: (s) => toast.success(s.is_enabled ? t('storeAdmin.status.opened') : t('storeAdmin.status.closedToast')),
        onError: (e) => toast.error(errorMessage(e)),
      },
    )

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('storeAdmin.status.title')}</CardTitle>
        <CardDescription>{t('storeAdmin.status.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <Switch id="store-open" checked={settings.is_enabled} disabled={!canManage || save.isPending} onCheckedChange={toggle} />
          <Label htmlFor="store-open">{t('storeAdmin.status.switch')}</Label>
        </div>
        <Badge variant={settings.is_enabled ? 'success' : 'outline'}>{settings.is_enabled ? t('storeAdmin.status.open') : t('storeAdmin.status.closed')}</Badge>
        {primary && (
          <a href={`https://${primary.host}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline">
            https://{primary.host} <ExternalLinkIcon className="size-3.5" />
          </a>
        )}
      </CardContent>
    </Card>
  )
}

function DetailsCard({ settings, canManage }: { settings: StorefrontSettings; canManage: boolean }) {
  const t = useT()
  const save = useSaveStorefrontSettingsMutation()
  const toValues = (s: StorefrontSettings): Values => ({ site_name: s.site_name, meta_description: s.meta_description ?? '' })
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(settings) })
  const { errors, isDirty } = form.formState
  useReportDirty('details', isDirty)

  useEffect(() => {
    form.reset(toValues(settings))
  }, [settings, form])

  const onSubmit = form.handleSubmit((v) =>
    save.mutate(
      { site_name: v.site_name, meta_description: v.meta_description || null },
      { onSuccess: () => toast.success(t('storeAdmin.details.saved')), onError: (e) => handleFormError(e, form.setError, FIELDS) },
    ),
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('storeAdmin.details.title')}</CardTitle>
        <CardDescription>{t('storeAdmin.details.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <fieldset disabled={!canManage} className="flex flex-col gap-4">
            <FormField label={t('storeAdmin.details.name')} error={errors.site_name?.message}><Input {...form.register('site_name')} /></FormField>
            <FormField label={t('storeAdmin.details.meta')} error={errors.meta_description?.message} hint={t('storeAdmin.details.metaHint')}>
              <Textarea rows={3} {...form.register('meta_description')} />
            </FormField>
          </fieldset>
          {canManage && (
            <Button type="submit" className="self-start" disabled={save.isPending || !isDirty}>
              {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {t('storeAdmin.details.save')}
            </Button>
          )}
        </form>
      </CardContent>
    </Card>
  )
}

function SearchEnginesCard({ settings, canManage }: { settings: StorefrontSettings; canManage: boolean }) {
  const t = useT()
  const save = useSaveStorefrontSettingsMutation()
  const allowed = settings.allow_indexing ?? true

  const toggle = (on: boolean) =>
    save.mutate(
      { allow_indexing: on },
      {
        onSuccess: (s) => toast.success((s.allow_indexing ?? on) ? t('storeAdmin.search.on') : t('storeAdmin.search.off')),
        onError: (e) => toast.error(errorMessage(e)),
      },
    )

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('storeAdmin.search.title')}</CardTitle>
        <CardDescription>{t('storeAdmin.search.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Switch id="allow-indexing" checked={allowed} disabled={!canManage || save.isPending} onCheckedChange={toggle} aria-describedby="allow-indexing-help" />
          <Label htmlFor="allow-indexing">{t('storeAdmin.search.allow')}</Label>
        </div>
        <p id="allow-indexing-help" className="text-sm text-muted-foreground">
          {t('storeAdmin.search.help')}
        </p>
      </CardContent>
    </Card>
  )
}


/** Store languages (E12b): whether shoppers may switch to Bangla, the first language, and Bengali digits. */
function LanguagesCard({ settings, canManage }: { settings: StorefrontSettings; canManage: boolean }) {
  const t = useT()
  const save = useSaveStorefrontSettingsMutation()
  const [error, setError] = useState<string | undefined>()
  const banglaEnabled = settings.bangla_enabled ?? true
  const defaultLocale: StoreLocale = banglaEnabled ? (settings.default_locale ?? 'en') : 'en'
  const banglaDigits = settings.bangla_digits ?? false
  const busy = !canManage || save.isPending

  const update = (input: Parameters<typeof save.mutate>[0], done: (s: StorefrontSettings) => string) => {
    setError(undefined)
    save.mutate(input, {
      onSuccess: (s) => toast.success(done(s)),
      onError: (e) => {
        const map = fieldErrorMap(e)
        const message = map.default_locale ?? map.bangla_enabled ?? map.bangla_digits ?? map.form ?? errorMessage(e)
        setError(message)
      },
    })
  }

  const toggleBangla = (on: boolean) =>
    // Bangla can only be the default language while it is enabled.
    update(on ? { bangla_enabled: true } : { bangla_enabled: false, ...(defaultLocale === 'bn' ? { default_locale: 'en' as const } : {}) }, (s) =>
      (s.bangla_enabled ?? on) ? t('storeAdmin.languages.banglaOn') : t('storeAdmin.languages.banglaOff'),
    )

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('storeAdmin.languages.title')}</CardTitle>
        <CardDescription>
          {t('storeAdmin.languages.descStart')}<span lang="bn">বাংলা</span>{t('storeAdmin.languages.descEnd')}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <Switch id="bangla-enabled" checked={banglaEnabled} disabled={busy} onCheckedChange={toggleBangla} aria-describedby="bangla-enabled-help" />
            <Label htmlFor="bangla-enabled">{t('storeAdmin.languages.offer')}</Label>
          </div>
          <p id="bangla-enabled-help" className="text-sm text-muted-foreground">{t('storeAdmin.languages.offerHelp')}</p>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="default-locale">{t('storeAdmin.languages.default')}</Label>
          <Select
            value={defaultLocale}
            disabled={busy}
            onValueChange={(v) => update({ default_locale: v as StoreLocale }, (s) => t('storeAdmin.languages.defaultSaved', { language: t(`storeAdmin.languages.${s.default_locale ?? (v as StoreLocale)}`) }))}
          >
            <SelectTrigger id="default-locale" className="w-full sm:w-64" aria-describedby="default-locale-help" aria-invalid={error ? true : undefined}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="en">{t('storeAdmin.languages.en')}</SelectItem>
              <SelectItem value="bn" disabled={!banglaEnabled}>{t('storeAdmin.languages.bn')}</SelectItem>
            </SelectContent>
          </Select>
          <p id="default-locale-help" className="text-sm text-muted-foreground">
            {banglaEnabled ? t('storeAdmin.languages.defaultHelp') : t('storeAdmin.languages.defaultNeedsBangla')}
          </p>
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <Switch
              id="bangla-digits"
              checked={banglaDigits}
              disabled={busy || !banglaEnabled}
              aria-describedby="bangla-digits-help"
              onCheckedChange={(on) => update({ bangla_digits: on }, (s) => ((s.bangla_digits ?? on) ? t('storeAdmin.languages.digitsOn') : t('storeAdmin.languages.digitsOff')))}
            />
            <Label htmlFor="bangla-digits">{t('storeAdmin.languages.digits')}</Label>
          </div>
          <p id="bangla-digits-help" className="text-sm text-muted-foreground">
            {t('storeAdmin.languages.digitsStart')}<span lang="bn">৳১,২৫০.০০</span>{t('storeAdmin.languages.digitsEnd')}
          </p>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  )
}

function CheckoutCard({ settings, canManage }: { settings: StorefrontSettings; canManage: boolean }) {
  const t = useT()
  const save = useSaveStorefrontSettingsMutation()
  const allowed = settings.guest_checkout_enabled ?? true

  const toggle = (on: boolean) =>
    save.mutate(
      { guest_checkout_enabled: on },
      {
        onSuccess: (s) => toast.success((s.guest_checkout_enabled ?? on) ? t('storeAdmin.checkout.guestOn') : t('storeAdmin.checkout.guestOff')),
        onError: (e) => toast.error(errorMessage(e)),
      },
    )

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('storeAdmin.checkout.title')}</CardTitle>
        <CardDescription>{t('storeAdmin.checkout.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <Switch id="guest-checkout" checked={allowed} disabled={!canManage || save.isPending} onCheckedChange={toggle} />
          <Label htmlFor="guest-checkout">{t('storeAdmin.checkout.guest')}</Label>
        </div>
        <CheckoutContactFields settings={settings} canManage={canManage} />
        <CheckoutAddressFields settings={settings} canManage={canManage} />
        {/* CF1: keyed by the saved list, so the editor starts over after each save. */}
        <CheckoutCustomFieldsEditor key={JSON.stringify(settings.checkout_custom_fields ?? [])} settings={settings} canManage={canManage} />
        {/* Keyed by the saved value, so the field resets when the setting changes. */}
        <ReturnWindowForm key={settings.return_window_days ?? 7} settings={settings} canManage={canManage} />
      </CardContent>
    </Card>
  )
}

const EMAIL_MODES: CheckoutEmailMode[] = ['required', 'optional', 'hidden']
const VERIFICATION_MODES: CheckoutPhoneVerification[] = ['off', 'cod', 'all']

/** BD1a: the e-mail field at checkout and checking the mobile number with an SMS code. */
function CheckoutContactFields({ settings, canManage }: { settings: StorefrontSettings; canManage: boolean }) {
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
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-email`}>{t('storeAdmin.checkout.email')}</Label>
        <Select value={email} onValueChange={(v) => change({ checkout_email: v as CheckoutEmailMode })} disabled={!canManage || save.isPending}>
          <SelectTrigger id={`${id}-email`} className="w-full" aria-describedby={`${id}-email-hint`}><SelectValue /></SelectTrigger>
          <SelectContent>
            {EMAIL_MODES.map((m) => <SelectItem key={m} value={m}>{t(`storeAdmin.checkout.email.${m}`)}</SelectItem>)}
          </SelectContent>
        </Select>
        <p id={`${id}-email-hint`} className="text-sm text-muted-foreground">{t(`storeAdmin.checkout.emailHint.${email}`)}</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-verify`}>{t('storeAdmin.checkout.verify')}</Label>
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
      {error && (
        <p role="alert" className="text-sm text-destructive sm:col-span-2">
          {error.message} {error.smsNotReady && smsLink}
        </p>
      )}
    </div>
  )
}

type AddressSetting = 'checkout_division' | 'checkout_postcode' | 'checkout_area'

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
]

/** TH1: division, thana and postcode fields of the checkout address. */
function CheckoutAddressFields({ settings, canManage }: { settings: StorefrontSettings; canManage: boolean }) {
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
    <div className="grid gap-4 sm:grid-cols-3">
      {ADDRESS_SETTINGS.map(({ key, label, modes }) => {
        const current = modes.find((m) => m.value === settings[key]) ?? modes[0]!
        return (
          <div key={key} className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-${key}`}>{t(label)}</Label>
            <Select value={current.value} onValueChange={(v) => change(key, v)} disabled={!canManage || save.isPending}>
              <SelectTrigger id={`${id}-${key}`} className="w-full" aria-describedby={`${id}-${key}-hint`}><SelectValue /></SelectTrigger>
              <SelectContent>
                {modes.map((m) => <SelectItem key={m.value} value={m.value}>{t(m.label)}</SelectItem>)}
              </SelectContent>
            </Select>
            <p id={`${id}-${key}-hint`} className="text-sm text-muted-foreground">{t(current.hint)}</p>
          </div>
        )
      })}
      {error && <p role="alert" className="text-sm text-destructive sm:col-span-3">{error}</p>}
    </div>
  )
}

/** Days after delivery in which signed-in customers may request a return; 0 turns customer returns off. */
function ReturnWindowForm({ settings, canManage }: { settings: StorefrontSettings; canManage: boolean }) {
  const t = useT()
  const save = useSaveStorefrontSettingsMutation()
  const current = String(settings.return_window_days ?? 7)
  const [value, setValue] = useState(current)
  useReportDirty('return-window', value.trim() !== current)
  const [error, setError] = useState<string | null>(null)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const days = Number(value)
    if (!/^\d{1,2}$/.test(value.trim()) || days > 60) {
      setError(t('storeAdmin.returns.check'))
      return
    }
    setError(null)
    save.mutate(
      { return_window_days: days },
      {
        onSuccess: (s) => toast.success((s.return_window_days ?? days) === 0 ? t('storeAdmin.returns.off') : t('storeAdmin.returns.on', { days: s.return_window_days ?? days })),
        onError: (err) => setError(fieldErrorMap(err).return_window_days ?? errorMessage(err)),
      },
    )
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-3">
      <FormField label={t('storeAdmin.returns.window')} error={error ?? undefined} hint={t('storeAdmin.returns.windowHint')} className="w-56">
        <Input inputMode="numeric" value={value} disabled={!canManage} onChange={(e) => setValue(e.target.value)} />
      </FormField>
      {canManage && (
        <Button type="submit" variant="outline" disabled={save.isPending || value.trim() === current}>
          {t('storeAdmin.returns.save')}
        </Button>
      )}
    </form>
  )
}

const NO_STORE = '__none__'

function AvailabilityCard({ settings, canManage }: { settings: StorefrontSettings; canManage: boolean }) {
  const t = useT()
  const save = useSaveStorefrontSettingsMutation()
  const branches = useBranchesQuery({ page: 1, per_page: 100, is_active: true })
  const [error, setError] = useState<string | undefined>()
  const groups = (branches.data?.items ?? []).map((b) => ({ branch: b, stores: b.stores.filter((s) => s.is_active || s.id === settings.fulfilment_store_id) })).filter((g) => g.stores.length > 0)

  const change = (value: string) => {
    setError(undefined)
    save.mutate(
      { fulfilment_store_id: value === NO_STORE ? null : value },
      {
        onSuccess: () => toast.success(t('storeAdmin.fulfilment.saved')),
        onError: (e) => {
          const map = fieldErrorMap(e)
          setError(map.fulfilment_store_id ?? map.form)
        },
      },
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('storeAdmin.fulfilment.title')}</CardTitle>
        <CardDescription>{t('storeAdmin.fulfilment.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <FormField label={t('storeAdmin.fulfilment.store')} error={error} hint={t('storeAdmin.fulfilment.help')}>
          <Select value={settings.fulfilment_store_id ?? NO_STORE} onValueChange={change} disabled={!canManage || save.isPending}>
            <SelectTrigger className="w-full sm:w-80" aria-label={t('storeAdmin.fulfilment.store')}><SelectValue placeholder={branches.isPending ? t('common.store.loading') : undefined} /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_STORE}>{t('storeAdmin.fulfilment.none')}</SelectItem>
              {groups.map(({ branch, stores }) => (
                <SelectGroup key={branch.id}>
                  <SelectLabel>{branch.name}</SelectLabel>
                  {stores.map((s) => <SelectItem key={s.id} value={s.id}>{s.name} ({s.code})</SelectItem>)}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      </CardContent>
    </Card>
  )
}

const HOME = '__home__'

/**
 * P2a "Opens on": the page a domain shows at its home address — a campaign page gives a promotion
 * its own address. The rest of the store keeps working on that domain.
 */
function EntryPathCell({ domain, canManage, pages }: { domain: StorefrontDomain; canManage: boolean; pages: { path: string; title: string }[] }) {
  const t = useT()
  const setEntry = useSetDomainEntryPathMutation()
  const current = domain.entry_path ?? null
  const options = current && !pages.some((p) => p.path === current) ? [...pages, { path: current, title: current }] : pages
  const label = current ? (options.find((p) => p.path === current)?.title ?? current) : t('storeAdmin.domains.home')

  if (!canManage) {
    return <span className={current ? '' : 'text-muted-foreground'}>{label}{current && <span className="block font-mono text-xs text-muted-foreground">{current}</span>}</span>
  }
  return (
    <Select
      value={current ?? HOME}
      disabled={setEntry.isPending}
      onValueChange={(v) => {
        const entryPath = v === HOME ? null : v
        setEntry.mutate(
          { id: domain.id, entryPath },
          {
            onSuccess: () => toast.success(entryPath ? t('storeAdmin.domains.opensOnPath', { host: domain.host, path: entryPath }) : t('storeAdmin.domains.opensOnHome', { host: domain.host })),
            onError: (e) => toast.error(fieldErrorMap(e).entry_path ?? errorMessage(e)),
          },
        )
      }}
    >
      <SelectTrigger className="w-full sm:w-72" aria-label={t('storeAdmin.domains.opensOnLabel', { host: domain.host })}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={HOME}>{t('storeAdmin.domains.home')}</SelectItem>
        {options.map((p) => <SelectItem key={p.path} value={p.path}>{p.title} ({p.path})</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

function DomainsCard({ domains, canManage }: { domains: StorefrontDomain[]; canManage: boolean }) {
  const t = useT()
  const add = useAddDomainMutation()
  const makePrimary = useMakeDomainPrimaryMutation()
  const remove = useRemoveDomainMutation()
  const [host, setHost] = useState('')
  useReportDirty('new-domain', host.trim() !== '')
  const [error, setError] = useState<string | undefined>()
  const [removing, setRemoving] = useState<StorefrontDomain | null>(null)
  const documents = useDocumentsQuery()
  // Campaign pages (`/p/<slug>`) that a domain can open on.
  const campaignPages = (documents.data ?? [])
    .filter((d) => d.kind === 'page' && d.key.startsWith('landing:'))
    .map((d) => ({ path: documentPath(d) ?? '', title: d.title || d.key, published: d.published !== null }))
    .filter((p) => p.path !== '')
    .map((p) => ({ path: p.path, title: p.published ? p.title : t('storeAdmin.domains.notPublished', { title: p.title }) }))

  const onAdd = (e: FormEvent) => {
    e.preventDefault()
    setError(undefined)
    add.mutate(host.trim(), {
      onSuccess: (d) => {
        toast.success(t('storeAdmin.domains.added', { host: d.host }))
        setHost('')
      },
      onError: (err) => {
        const map = fieldErrorMap(err)
        setError(map.host ?? map.form)
      },
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('storeAdmin.domains.title')}</CardTitle>
        <CardDescription>{t('storeAdmin.domains.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {domains.length === 0 ? (
          <EmptyState title={t('storeAdmin.domains.empty')} description={t('storeAdmin.domains.emptyHint')} />
        ) : (
          <ul className="divide-y rounded-md border" aria-label={t('storeAdmin.domains.title')}>
            {domains.map((d) => (
              <li key={d.id} className="flex flex-col gap-2 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 font-medium break-all">{d.host}</span>
                  <Badge variant={d.is_primary ? 'soft' : 'outline'}>{t(d.is_primary ? 'storeAdmin.domains.primary' : 'storeAdmin.domains.alias')}</Badge>
                  {canManage && (
                    <div className="ml-auto flex items-center">
                      {!d.is_primary && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={makePrimary.isPending}
                          onClick={() => makePrimary.mutate(d.id, { onSuccess: () => toast.success(t('storeAdmin.domains.nowPrimary', { host: d.host })), onError: (e) => toast.error(errorMessage(e)) })}
                        >
                          <StarIcon data-icon="inline-start" /> {t('storeAdmin.domains.makePrimary')}
                        </Button>
                      )}
                      <Button variant="ghost" size="icon-sm" aria-label={t('storeAdmin.action.remove', { name: d.host })} onClick={() => setRemoving(d)}><Trash2Icon /></Button>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span className="text-muted-foreground">{t('storeAdmin.domains.opensOn')}</span>
                  <EntryPathCell domain={d} canManage={canManage} pages={campaignPages} />
                </div>
              </li>
            ))}
          </ul>
        )}

        {canManage && (
          <form onSubmit={onAdd} noValidate className="flex flex-wrap items-start gap-2">
            <FormField label={t('storeAdmin.domains.new')} error={error} hint={t('storeAdmin.domains.newHint')} className="min-w-64 flex-1">
              <Input value={host} onChange={(e) => setHost(e.target.value)} placeholder="shop.example.com" autoCapitalize="none" spellCheck={false} />
            </FormField>
            <Button type="submit" variant="outline" className="mt-6" disabled={add.isPending || !host.trim()}>
              {add.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <PlusIcon data-icon="inline-start" />}
              {t('storeAdmin.domains.add')}
            </Button>
          </form>
        )}

        <ConfirmDialog
          open={removing !== null}
          onOpenChange={(open) => !open && setRemoving(null)}
          title={t('storeAdmin.domains.removeTitle', { host: removing?.host ?? '' })}
          description={t('storeAdmin.domains.removeDescription')}
          confirmLabel={t('common.remove')}
          pending={remove.isPending}
          onConfirm={() =>
            removing &&
            remove.mutate(removing.id, {
              onSuccess: () => toast.success(t('storeAdmin.domains.removed', { host: removing.host })),
              onError: (e) => toast.error(errorMessage(e)),
              onSettled: () => setRemoving(null),
            })
          }
        />
      </CardContent>
    </Card>
  )
}

export function StorefrontSettingsPage() {
  const t = useT()
  const can = useCan()
  const canManage = can('storefront.manage')
  const settings = useStorefrontSettingsQuery()
  const domains = useStorefrontDomainsQuery()
  // UX-OS-04: one leave guard for the page's forms that each have their own Save.
  const unsaved = useDirtyParts()
  const leavingRef = useRef(false)

  return (
    <DirtyPartsContext.Provider value={unsaved.report}>
      <div className="flex flex-col gap-6">
        <UnsavedGuard when={unsaved.dirty} leavingRef={leavingRef} />
        <StorefrontHeader />
        {settings.isPending || domains.isPending ? (
          <LoadingState rows={4} label={t('storeAdmin.settings.loading')} />
        ) : settings.error || domains.error ? (
          <ErrorState error={settings.error ?? domains.error} onRetry={() => void Promise.all([settings.refetch(), domains.refetch()])} />
        ) : (
          // UX2: the store itself on the left (address, name, search, languages); ordering rules on the right.
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-6">
              <StatusCard settings={settings.data} primary={domains.data.find((d) => d.is_primary)} canManage={canManage} />
              <DomainsCard domains={domains.data} canManage={canManage} />
              <DetailsCard settings={settings.data} canManage={canManage} />
              <SearchEnginesCard settings={settings.data} canManage={canManage} />
              <LanguagesCard settings={settings.data} canManage={canManage} />
              {/* P2b: keyed by the saved number so the field shows the server's form after saving. */}
              <SharingCard key={settings.data.whatsapp_number ?? ''} settings={settings.data} canManage={canManage} />
            </div>
            <div className="flex min-w-0 flex-col gap-6">
              <AvailabilityCard settings={settings.data} canManage={canManage} />
              <CheckoutCard settings={settings.data} canManage={canManage} />
              <ShopperEmailsCard settings={settings.data} canManage={canManage} />
              <CodReviewCard settings={settings.data} canManage={canManage} />
              <CodAdvanceCard settings={settings.data} canManage={canManage} />
            </div>
          </div>
        )}
      </div>
    </DirtyPartsContext.Provider>
  )
}
