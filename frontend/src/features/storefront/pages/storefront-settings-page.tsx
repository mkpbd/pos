import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ExternalLinkIcon, Loader2Icon, PlusIcon, StarIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { CardHead } from '@/components/common/card-head'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { InDesignOrder, PageFields, PageItem, PageLayout, PagePart } from '@/components/common/page-part'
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
  type StoreLocale,
  type StorefrontDomain,
  type StorefrontSettings,
} from '@/features/storefront/api'
import { CheckoutFieldsPanel } from '@/features/storefront/components/checkout-fields-panel'
import { CodReviewCard } from '@/features/storefront/components/cod-review-card'
import { CodAdvanceCard } from '@/features/storefront/components/cod-advance-card'
import { SharingCard } from '@/features/storefront/components/sharing-card'
import { ShopperEmailsCard } from '@/features/storefront/components/shopper-emails-card'
import { StorefrontHeader } from '@/features/storefront/components/storefront-header'
import { documentPath, useDocumentsQuery } from '@/features/store-builder/api'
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
      <CardHead title={t('storeAdmin.status.title')} description={t('storeAdmin.status.description')} />
      <CardContent className="flex flex-wrap items-center gap-4">
        <InDesignOrder>
          <PageItem id="is_enabled">
            {(words) => (
              <div className="flex items-center gap-2">
                <Switch id="store-open" checked={settings.is_enabled} disabled={!canManage || save.isPending} onCheckedChange={toggle} />
                <Label htmlFor="store-open">{words(t('storeAdmin.status.switch'))}</Label>
              </div>
            )}
          </PageItem>
          <PageItem id="state">
            <Badge variant={settings.is_enabled ? 'success' : 'outline'}>{settings.is_enabled ? t('storeAdmin.status.open') : t('storeAdmin.status.closed')}</Badge>
          </PageItem>
          {primary && (
            <PageItem id="address">
              <a href={`https://${primary.host}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline">
                https://{primary.host} <ExternalLinkIcon className="size-3.5" />
              </a>
            </PageItem>
          )}
        </InDesignOrder>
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
      <CardHead title={t('storeAdmin.details.title')} description={t('storeAdmin.details.description')} />
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <PageFields as="fieldset" disabled={!canManage} className="flex flex-col gap-4">
            <FormField name="site_name" label={t('storeAdmin.details.name')} error={errors.site_name?.message}><Input {...form.register('site_name')} /></FormField>
            <FormField name="meta_description" label={t('storeAdmin.details.meta')} error={errors.meta_description?.message} hint={t('storeAdmin.details.metaHint')}>
              <Textarea rows={3} {...form.register('meta_description')} />
            </FormField>
          </PageFields>
          {canManage && (
            <PageItem id="save">
              {(words) => (
                <Button type="submit" className="self-start" disabled={save.isPending || !isDirty}>
                  {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                  {words(t('storeAdmin.details.save'))}
                </Button>
              )}
            </PageItem>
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
      <CardHead title={t('storeAdmin.search.title')} description={t('storeAdmin.search.description')} />
      <CardContent className="flex flex-col gap-2">
        <PageItem id="allow_indexing">
          {(words, help) => (
            <>
              <div className="flex items-center gap-2">
                <Switch id="allow-indexing" checked={allowed} disabled={!canManage || save.isPending} onCheckedChange={toggle} aria-describedby="allow-indexing-help" />
                <Label htmlFor="allow-indexing">{words(t('storeAdmin.search.allow'))}</Label>
              </div>
              <p id="allow-indexing-help" className="text-sm text-muted-foreground">
                {help(t('storeAdmin.search.help'))}
              </p>
            </>
          )}
        </PageItem>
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
        <PageItem id="heading">{(words) => <CardTitle>{words(t('storeAdmin.languages.title'))}</CardTitle>}</PageItem>
        <PageItem id="intro">
          <CardDescription>
            {t('storeAdmin.languages.descStart')}<span lang="bn">বাংলা</span>{t('storeAdmin.languages.descEnd')}
          </CardDescription>
        </PageItem>
      </CardHeader>
      <PageFields as={CardContent} className="flex flex-col gap-4">
        <PageItem id="bangla_enabled">
          {(words, help) => (
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <Switch id="bangla-enabled" checked={banglaEnabled} disabled={busy} onCheckedChange={toggleBangla} aria-describedby="bangla-enabled-help" />
                <Label htmlFor="bangla-enabled">{words(t('storeAdmin.languages.offer'))}</Label>
              </div>
              <p id="bangla-enabled-help" className="text-sm text-muted-foreground">{help(t('storeAdmin.languages.offerHelp'))}</p>
            </div>
          )}
        </PageItem>

        <PageItem id="default_locale">
          {(words) => (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="default-locale">{words(t('storeAdmin.languages.default'))}</Label>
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
          )}
        </PageItem>

        <PageItem id="bangla_digits">
          {(words, help) => (
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <Switch
                  id="bangla-digits"
                  checked={banglaDigits}
                  disabled={busy || !banglaEnabled}
                  aria-describedby="bangla-digits-help"
                  onCheckedChange={(on) => update({ bangla_digits: on }, (s) => ((s.bangla_digits ?? on) ? t('storeAdmin.languages.digitsOn') : t('storeAdmin.languages.digitsOff')))}
                />
                <Label htmlFor="bangla-digits">{words(t('storeAdmin.languages.digits'))}</Label>
              </div>
              <p id="bangla-digits-help" className="text-sm text-muted-foreground">
                {help(<>{t('storeAdmin.languages.digitsStart')}<span lang="bn">৳১,২৫০.০০</span>{t('storeAdmin.languages.digitsEnd')}</>)}
              </p>
            </div>
          )}
        </PageItem>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </PageFields>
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
      <CardHead title={t('storeAdmin.checkout.title')} description={t('storeAdmin.checkout.description')} />
      <CardContent className="flex flex-col gap-4">
        <PageItem id="guest_checkout_enabled">
          {(words) => (
            <div className="flex items-center gap-2">
              <Switch id="guest-checkout" checked={allowed} disabled={!canManage || save.isPending} onCheckedChange={toggle} />
              <Label htmlFor="guest-checkout">{words(t('storeAdmin.checkout.guest'))}</Label>
            </div>
          )}
        </PageItem>
        {/* CF2: the same fields panel as the page builder's checkout section. */}
        <CheckoutFieldsPanel settings={settings} canManage={canManage} />
        {/* Keyed by the saved value, so the field resets when the setting changes. */}
        <ReturnWindowForm key={settings.return_window_days ?? 7} settings={settings} canManage={canManage} />
      </CardContent>
    </Card>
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
    <PageItem id="return_window_days">
      {(words, help) => (
        <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-3">
          <FormField label={words(t('storeAdmin.returns.window'))} error={error ?? undefined} hint={help(t('storeAdmin.returns.windowHint'))} className="w-56">
            <Input inputMode="numeric" value={value} disabled={!canManage} onChange={(e) => setValue(e.target.value)} />
          </FormField>
          {canManage && (
            <PageItem id="save_return_window">
              {(own) => (
                <Button type="submit" variant="outline" disabled={save.isPending || value.trim() === current}>
                  {own(t('storeAdmin.returns.save'))}
                </Button>
              )}
            </PageItem>
          )}
        </form>
      )}
    </PageItem>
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
      <CardHead title={t('storeAdmin.fulfilment.title')} description={t('storeAdmin.fulfilment.description')} />
      <CardContent>
        <FormField name="fulfilment_store_id" label={t('storeAdmin.fulfilment.store')} error={error} hint={t('storeAdmin.fulfilment.help')}>
          {(label) => <Select value={settings.fulfilment_store_id ?? NO_STORE} onValueChange={change} disabled={!canManage || save.isPending}>
            <SelectTrigger className="w-full sm:w-80" aria-label={label}><SelectValue placeholder={branches.isPending ? t('common.store.loading') : undefined} /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_STORE}>{t('storeAdmin.fulfilment.none')}</SelectItem>
              {groups.map(({ branch, stores }) => (
                <SelectGroup key={branch.id}>
                  <SelectLabel>{branch.name}</SelectLabel>
                  {stores.map((s) => <SelectItem key={s.id} value={s.id}>{s.name} ({s.code})</SelectItem>)}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>}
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
      <CardHead title={t('storeAdmin.domains.title')} description={t('storeAdmin.domains.description')} />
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
                        <PageItem id="make_primary">
                          {(words) => (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={makePrimary.isPending}
                              onClick={() => makePrimary.mutate(d.id, { onSuccess: () => toast.success(t('storeAdmin.domains.nowPrimary', { host: d.host })), onError: (e) => toast.error(errorMessage(e)) })}
                            >
                              <StarIcon data-icon="inline-start" /> {words(t('storeAdmin.domains.makePrimary'))}
                            </Button>
                          )}
                        </PageItem>
                      )}
                      <PageItem id="remove">
                        <Button variant="ghost" size="icon-sm" aria-label={t('storeAdmin.action.remove', { name: d.host })} onClick={() => setRemoving(d)}><Trash2Icon /></Button>
                      </PageItem>
                    </div>
                  )}
                </div>
                <PageItem id="opens_on">
                  {(words) => (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                      <span className="text-muted-foreground">{words(t('storeAdmin.domains.opensOn'))}</span>
                      <EntryPathCell domain={d} canManage={canManage} pages={campaignPages} />
                    </div>
                  )}
                </PageItem>
              </li>
            ))}
          </ul>
        )}

        {canManage && (
          <form onSubmit={onAdd} noValidate className="flex flex-wrap items-start gap-2">
            <FormField name="host" label={t('storeAdmin.domains.new')} error={error} hint={t('storeAdmin.domains.newHint')} className="min-w-64 flex-1">
              <Input value={host} onChange={(e) => setHost(e.target.value)} placeholder="shop.example.com" autoCapitalize="none" spellCheck={false} />
            </FormField>
            <PageItem id="add">
              {(words) => (
                <Button type="submit" variant="outline" className="mt-6" disabled={add.isPending || !host.trim()}>
                  {add.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <PlusIcon data-icon="inline-start" />}
                  {words(t('storeAdmin.domains.add'))}
                </Button>
              )}
            </PageItem>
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
          <PagePart id="status"><LoadingState rows={4} label={t('storeAdmin.settings.loading')} /></PagePart>
        ) : settings.error || domains.error ? (
          <PagePart id="status"><ErrorState error={settings.error ?? domains.error} onRetry={() => void Promise.all([settings.refetch(), domains.refetch()])} /></PagePart>
        ) : (
          // UX2: the store itself on the left (address, name, search, languages); ordering rules on the right.
          <PageLayout className="grid items-start gap-6 lg:grid-cols-2">
            <PageLayout className="flex min-w-0 flex-col gap-6">
              <PagePart id="status"><StatusCard settings={settings.data} primary={domains.data.find((d) => d.is_primary)} canManage={canManage} /></PagePart>
              <PagePart id="domains"><DomainsCard domains={domains.data} canManage={canManage} /></PagePart>
              <PagePart id="details"><DetailsCard settings={settings.data} canManage={canManage} /></PagePart>
              <PagePart id="search"><SearchEnginesCard settings={settings.data} canManage={canManage} /></PagePart>
              <PagePart id="languages"><LanguagesCard settings={settings.data} canManage={canManage} /></PagePart>
              {/* P2b: keyed by the saved number so the field shows the server's form after saving. */}
              <PagePart id="sharing"><SharingCard key={settings.data.whatsapp_number ?? ''} settings={settings.data} canManage={canManage} /></PagePart>
            </PageLayout>
            <PageLayout className="flex min-w-0 flex-col gap-6">
              <PagePart id="availability"><AvailabilityCard settings={settings.data} canManage={canManage} /></PagePart>
              <PagePart id="checkout"><CheckoutCard settings={settings.data} canManage={canManage} /></PagePart>
              <PagePart id="shopper_emails"><ShopperEmailsCard settings={settings.data} canManage={canManage} /></PagePart>
              <PagePart id="cod_review"><CodReviewCard settings={settings.data} canManage={canManage} /></PagePart>
              <PagePart id="cod_advance"><CodAdvanceCard settings={settings.data} canManage={canManage} /></PagePart>
            </PageLayout>
          </PageLayout>
        )}
      </div>
    </DirtyPartsContext.Provider>
  )
}
