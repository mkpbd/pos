/*
 * Building blocks of the inspector forms: link target picker, media chooser (returns the media
 * ref so the canvas can draw it at once), theme colour picker and the Bangla section of a node.
 */

import { useContext, useId, useMemo, useState, useSyncExternalStore } from 'react'
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckIcon, ChevronDownIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { mediaKeys, useMediaLookup, type MediaItem } from '@/features/media/api'
import { MediaPicker, MediaThumb } from '@/features/media/components/media-picker'
import { visibleNavItems } from '@/app/navigation'
import { useCurrentUserQuery } from '@/features/auth/api'
import { useLinkTargetsQuery, useThemeQuery } from '@/features/storefront/api'
import { BanglaTranslations } from '@/features/translations/components/bangla-translations'
import { enumLabel } from '@/i18n/labels'
import type { AdminMessageKey } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { readBn, type TranslationField } from '@/features/translations/translations'
import { withBangla, type Translations } from './bangla'
import { BanglaFirstContext } from './bangla-first-context'
import { api, toPaginated } from '@/lib/api/client'
import { cn } from '@/lib/utils'
import type { MediaRef } from '@/storefront/types'
import { THEME_COLOR_ROLES } from '@/storefront/builder/validate'
import type { Section } from '@/storefront/builder/types'
import { builderAdminKeys, type CanvasContext } from '../api'
import { useAppCanvasContext } from '../app-document'
import { matchScore } from '../command-model'
import { EditorStoreContext, type EditorStore } from '../store'
import { useAppDesign } from '../app-design-context'
import { contactLinks, newAnchor, orderFormSection, pageSections, readWhatsApp, sectionAnchor, sectionText, whatsAppLink, withSectionAnchor } from './link-choices'

export type Errors = Record<string, string>

export function FieldError({ id, message }: { id?: string; message?: string }) {
  return message ? <p id={id} className="text-xs text-destructive">{message}</p> : null
}

/* ----------------------------------------------------------------------------------------------
 * Link target picker
 * -------------------------------------------------------------------------------------------- */

const NONE = 'none'
const CUSTOM = 'custom'
// B24a: f-commerce choices (not offered by `siteOnly` pickers: banners and section config keep site links).
const WHATSAPP = 'contact:whatsapp'
const MESSENGER = 'contact:messenger'
const CALL = 'contact:call'
const ORDER_FORM = 'here:order'
const SECTION = 'here:section'
/** The server's limit for a link (LinkTarget). */
const LINK_MAX = 255

type LinkOption = { key: string; label: string; url: string; disabled?: boolean; hint?: string }

/** Store pages, categories, brands and blog targets as `{key, label, url}`, grouped; U1: on an application page the admin pages this person can open. */
function useLinkOptions(app: boolean): { group: string; options: LinkOption[] }[] {
  const t = useT()
  const targets = useLinkTargetsQuery(!app)
  const me = useCurrentUserQuery().data
  if (app) return me ? [{ group: t('appDesigns.link.pages'), options: visibleNavItems(me).map((item) => ({ key: `admin:${item.to}`, label: t(item.label), url: item.to })) }] : []
  const data = targets.data
  const groups: { group: string; options: LinkOption[] }[] = [
    {
      group: t('builderInspector.link.group.store'),
      options: [
        { key: 'store:home', label: t('builderInspector.link.home'), url: '/' },
        { key: 'store:shop', label: t('builderInspector.link.shop'), url: '/shop' },
        { key: 'store:blog', label: t('builderInspector.link.blog'), url: '/blog' },
        { key: 'store:cart', label: t('builderInspector.link.cart'), url: '/cart' },
        { key: 'store:checkout', label: t('builderInspector.link.checkout'), url: '/checkout' },
      ],
    },
  ]
  if (!data) return groups
  const add = (group: string, options: LinkOption[]) => {
    if (options.length > 0) groups.push({ group, options })
  }
  add(t('builderInspector.link.group.pages'), data.pages.map((p) => ({ key: `page:${p.id}`, label: `${p.title}${p.status === 'draft' ? t('builderInspector.link.draftSuffix') : ''}`, url: `/pages/${p.slug}` })))
  add(t('builderInspector.link.group.categories'), (data.categories ?? []).filter((c) => c.url).map((c) => ({ key: `category:${c.id}`, label: c.name, url: c.url as string })))
  add(t('builderInspector.link.group.brands'), (data.brands ?? []).filter((b) => b.url).map((b) => ({ key: `brand:${b.id}`, label: b.name, url: b.url as string })))
  add(t('builderInspector.link.group.blogCategories'), (data.blog_categories ?? []).map((c) => ({ key: `blog_category:${c.id}`, label: c.name, url: `/blog/category/${c.slug}` })))
  add(t('builderInspector.link.group.blogPosts'), (data.blog_posts ?? []).map((p) => ({ key: `blog_post:${p.id}`, label: `${p.title}${(p.state ?? p.status) === 'published' ? '' : ` (${enumLabel(t, 'builderInspector.link.postState', p.state ?? p.status)})`}`, url: `/blog/${p.slug}` })))
  return groups
}

const NO_SECTIONS: Section[] = []
const noSubscribe = () => () => {}

/** B24a: the open document's sections (none outside the editor). */
function useEditorSections(store: EditorStore | null): Section[] {
  const sections = useSyncExternalStore(store?.subscribe ?? noSubscribe, () => store?.getState().content.sections ?? NO_SECTIONS)
  return useMemo(() => pageSections(sections), [sections])
}

/** Which f-commerce choice a link is; null for other links. */
function specialKey(value: string | null, orderAnchor: string | null): string | null {
  if (!value) return null
  if (readWhatsApp(value)) return WHATSAPP
  if (value.startsWith('https://m.me/')) return MESSENGER
  if (value.startsWith('tel:')) return CALL
  if (value.startsWith('#')) return orderAnchor !== null && value === `#${orderAnchor}` ? ORDER_FORM : SECTION
  return null
}

/**
 * Where a link leads: a store page, category, brand or blog target, or a custom path / URL.
 * Optional links offer "No link" (`null`). B24a: also WhatsApp / Messenger chat, a call, the order
 * form or a section of this page (`#anchor`; a section without one gets one in the same undo
 * step) — not with `siteOnly` (banners, section config: their links are site paths only) and not
 * on an application page (U1), whose links lead to admin pages.
 */
export function LinkField({ label, value, onChange, required = false, error, hint, siteOnly: site = false }: {
  label: string
  value: string | null
  onChange: (url: string | null) => void
  required?: boolean
  error?: string
  hint?: string
  siteOnly?: boolean
}) {
  const t = useT()
  const id = useId()
  const app = useAppDesign()
  const siteOnly = site || app
  const store = useContext(EditorStoreContext)
  const sections = useEditorSections(siteOnly ? null : store)
  // The editor has loaded its canvas context (the store bootstrap); never fetched from here.
  const canvas = useQuery<CanvasContext>({ queryKey: builderAdminKeys.canvasContext, queryFn: skipToken })
  const groups = useLinkOptions(app)
  const all = groups.flatMap((g) => g.options)
  const orderSection = orderFormSection(sections)
  const special = siteOnly ? null : specialKey(value, orderSection ? sectionAnchor(orderSection) : null)
  const match = special || !value ? undefined : all.find((o) => o.url === value)
  const [custom, setCustom] = useState(() => value !== null && value !== '' && !match && !special)
  // "A section on this page" chosen: the old link stays until a section is picked (undo ends it).
  const [choosingFrom, setChoosingFrom] = useState<string | null | undefined>(undefined)
  const sectionMode = choosingFrom !== undefined && (value === choosingFrom || value?.startsWith('#') === true)
  const selected = custom ? CUSTOM : sectionMode ? SECTION : (special ?? (value !== null && !match ? CUSTOM : (match?.key ?? (required ? CUSTOM : NONE))))
  const messageId = `${id}-message`
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')

  const contacts = contactLinks(canvas.data?.bootstrap)
  const extra: { group: string; options: LinkOption[] }[] = siteOnly
    ? []
    : [
        {
          group: t('builderInspector.link.group.contact'),
          options: [
            { key: WHATSAPP, label: t('builderInspector.link.whatsapp'), url: contacts.whatsapp ?? '', disabled: !contacts.whatsapp, hint: t('builderInspector.link.whatsappMissing') },
            { key: MESSENGER, label: t('builderInspector.link.messenger'), url: contacts.messenger ?? '', disabled: !contacts.messenger, hint: t('builderInspector.link.messengerMissing') },
            { key: CALL, label: t('builderInspector.link.call'), url: contacts.call ?? '', disabled: !contacts.call, hint: t('builderInspector.link.callMissing') },
          ],
        },
        ...(store
          ? [
              {
                group: t('builderInspector.link.group.thisPage'),
                options: [
                  { key: ORDER_FORM, label: t('builderInspector.link.orderForm'), url: '', disabled: !orderSection, hint: t('builderInspector.link.orderFormMissing') },
                  { key: SECTION, label: t('builderInspector.link.section'), url: '', disabled: sections.length === 0, hint: t('builderInspector.link.sectionMissing') },
                ],
              },
            ]
          : []),
      ]
  const shown = [...groups.slice(0, 1), ...extra, ...groups.slice(1)]

  /** Links to a section, giving it an anchor first when it has none — one undo step for both. */
  const linkToSection = (section: Section, preferred?: string) => {
    const anchor = sectionAnchor(section)
    if (anchor) return onChange(`#${anchor}`)
    if (!store) return
    const next = newAnchor(sections, section, preferred)
    if (!store.getState().apply((content) => withSectionAnchor(content, section.id, next))) return
    const mark = store.getState().history.past.at(-1)
    onChange(`#${next}`)
    // Drop the snapshot taken between the anchor and the link: undo takes both back.
    const { history } = store.getState()
    if (history.past.length >= 2 && history.past.at(-2) === mark) store.setState({ history: { ...history, past: history.past.slice(0, -1) } })
  }

  const choose = (key: string) => {
    setOpen(false)
    setSearch('')
    setCustom(false)
    setChoosingFrom(undefined)
    if (key === NONE) return onChange(null)
    if (key === CUSTOM) {
      setCustom(true)
      return onChange(value ?? (required ? '' : null))
    }
    if (key === ORDER_FORM) return orderSection ? linkToSection(orderSection, 'order') : undefined
    if (key === SECTION) return setChoosingFrom(value)
    const option = [...all, ...extra.flatMap((g) => g.options)].find((o) => o.key === key)
    if (option?.url) onChange(option.url)
  }
  const top: LinkOption[] = [...(required ? [] : [{ key: NONE, label: t('builderInspector.link.none'), url: '' }]), { key: CUSTOM, label: t('builderInspector.link.custom'), url: '' }]
  const selectedLabel = [...top, ...shown.flatMap((g) => g.options)].find((o) => o.key === selected)?.label ?? ''
  const listed = search.trim() === ''
    ? { top, groups: shown }
    : {
        top: top.filter((o) => matchScore(search, o.label, false) > 0),
        groups: shown.map((g) => ({ ...g, options: g.options.filter((o) => matchScore(search, `${o.label} ${g.group}`, false) > 0) })).filter((g) => g.options.length > 0),
      }

  const whatsApp = selected === WHATSAPP ? readWhatsApp(value) : null
  const linkedSection = value?.startsWith('#') ? sections.find((s) => sectionAnchor(s) === value.slice(1)) : undefined

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${id}-target`}>{label}</Label>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (!next) setSearch('')
        }}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            id={`${id}-target`}
            aria-expanded={open}
            aria-describedby={error || hint ? messageId : undefined}
            // Looks like the inspector's other dropdowns (SelectTrigger).
            className="w-full justify-between border-input bg-transparent pr-2 pl-2.5 font-normal aria-expanded:bg-transparent dark:bg-input/30 dark:aria-expanded:bg-input/30"
          >
            <span className="truncate">{selectedLabel}</span>
            <ChevronDownIcon className="opacity-50" aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-(--radix-popover-trigger-width) min-w-72 p-0" align="start">
          {/* R21 (G29): every word of the search is looked for in the name and its group, in any order. */}
          <Command label={t('builderInspector.link.search')} shouldFilter={false} defaultValue={selected} loop>
            <CommandInput placeholder={t('builderInspector.link.search')} value={search} onValueChange={setSearch} />
            <CommandList className="max-h-80">
              <CommandEmpty>{t('builderInspector.link.noMatch')}</CommandEmpty>
              {listed.top.map((o) => (
                <CommandItem key={o.key} value={o.key} data-checked={selected === o.key} onSelect={() => choose(o.key)}>
                  {o.label}
                </CommandItem>
              ))}
              {listed.groups.map((g) => (
                <CommandGroup key={g.group} heading={g.group}>
                  {g.options.map((o) => (
                    <CommandItem key={o.key} value={o.key} disabled={o.disabled} data-checked={selected === o.key} onSelect={() => choose(o.key)}>
                      {o.disabled && o.hint ? (
                        <span className="flex flex-col items-start">
                          <span>{o.label}</span>
                          <span className="text-xs text-muted-foreground">{o.hint}</span>
                        </span>
                      ) : (
                        o.label
                      )}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {selected === CUSTOM && (
        <Input
          aria-label={t('builderInspector.link.address', { label })}
          placeholder={app ? '/customers' : t('builderInspector.link.placeholder')}
          spellCheck={false}
          maxLength={2048}
          value={value ?? ''}
          aria-invalid={error ? true : undefined}
          onChange={(e) => onChange(e.target.value === '' && !required ? null : e.target.value)}
        />
      )}
      {whatsApp && <WhatsAppMessage key={whatsApp.number} number={whatsApp.number} initial={whatsApp.text} onChange={onChange} />}
      {selected === CALL && (
        <div className="flex flex-col gap-1">
          <Input
            type="tel"
            inputMode="tel"
            aria-label={t('builderInspector.link.phone')}
            maxLength={30}
            value={value?.startsWith('tel:') ? value.slice(4) : ''}
            aria-invalid={error ? true : undefined}
            onChange={(e) => onChange(`tel:${e.target.value.replace(/[\s().]/g, '')}`)}
          />
          <p className="text-xs text-muted-foreground">{t('builderInspector.link.phoneHint')}</p>
        </div>
      )}
      {selected === SECTION && (
        <Select
          value={linkedSection?.id}
          onValueChange={(sectionId) => {
            const section = sections.find((s) => s.id === sectionId)
            if (section) linkToSection(section)
          }}
        >
          <SelectTrigger className="w-full" aria-label={t('builderInspector.link.whichSection')}>
            <SelectValue placeholder={t('builderInspector.link.chooseSection')} />
          </SelectTrigger>
          <SelectContent>
            {sections.map((section, i) => {
              const text = sectionText(section)
              return (
                <SelectItem key={section.id} value={section.id}>
                  {`${t('builderInspector.link.sectionN', { n: i + 1 })}${text ? ` · ${text}` : ''}`}
                </SelectItem>
              )
            })}
          </SelectContent>
        </Select>
      )}
      {error ? <FieldError id={messageId} message={error} /> : hint ? <p id={messageId} className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

/** B24a: a link picker for site links only (banners, section config). */
export function SiteLinkField(props: Omit<Parameters<typeof LinkField>[0], 'siteOnly'>) {
  return <LinkField {...props} siteOnly />
}

/** The optional message a WhatsApp link opens with (kept within the server's link length). */
function WhatsAppMessage({ number, initial, onChange }: { number: string; initial: string; onChange: (url: string) => void }) {
  const t = useT()
  const id = useId()
  const [text, setText] = useState(initial)
  const tooLong = whatsAppLink(number, text).length > LINK_MAX
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id} className="text-xs font-normal text-muted-foreground">{t('builderInspector.link.message')}</Label>
      <Input
        id={id}
        placeholder={t('builderInspector.link.messagePlaceholder')}
        value={text}
        aria-invalid={tooLong ? true : undefined}
        onChange={(e) => {
          setText(e.target.value)
          const url = whatsAppLink(number, e.target.value)
          if (url.length <= LINK_MAX) onChange(url)
        }}
      />
      {tooLong ? <FieldError message={t('builderInspector.link.messageTooLong')} /> : <p className="text-xs text-muted-foreground">{t('builderInspector.link.messageHint')}</p>}
    </div>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Media chooser
 * -------------------------------------------------------------------------------------------- */

const toRef = (m: MediaItem): MediaRef => ({ id: m.id, url: m.url, srcset: m.srcset, width: m.width, height: m.height, alt: m.alt, focal: m.focal ?? null })

/** A single image from the media library with "Choose / Change / Remove"; reports the chosen image's ref. */
export function ImageChooser({ value, onChange, title, error }: {
  value: string | null
  onChange: (id: string | null, ref?: MediaRef) => void
  title: string
  error?: string
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const queryClient = useQueryClient()
  const { byId } = useMediaLookup(value ? [value] : [])

  const pick = async (id: string | undefined) => {
    if (!id) return
    // The picker's pages are in the cache; anything else (just uploaded on another page) is looked up.
    let item: MediaItem | undefined
    for (const [, data] of queryClient.getQueriesData<{ items?: MediaItem[] }>({ queryKey: mediaKeys.all })) {
      item = data?.items?.find((m) => m.id === id)
      if (item) break
    }
    if (!item) {
      try {
        item = (await api.get<MediaItem[]>('/media', { query: { ids: id, per_page: 1 } }).then(toPaginated)).items[0]
      } catch {
        item = undefined
      }
    }
    onChange(id, item ? toRef(item) : undefined)
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-3">
        {value ? <MediaThumb id={value} byId={byId} className="size-20" /> : <span className="flex size-20 items-center justify-center rounded-md border border-dashed text-xs text-muted-foreground">{t('builderInspector.image.none')}</span>}
        <div className="flex flex-col gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>{t(value ? 'builderInspector.image.change' : 'builderInspector.image.choose')}</Button>
          {value && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
              <XIcon data-icon="inline-start" /> {t('builderInspector.image.remove')}
            </Button>
          )}
        </div>
      </div>
      <FieldError message={error} />
      <MediaPicker open={open} onOpenChange={setOpen} title={title} selected={value ? [value] : []} onConfirm={(ids) => void pick(ids[0])} />
    </div>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Colour: theme swatches + hex
 * -------------------------------------------------------------------------------------------- */

const ROLE_LABELS: Record<(typeof THEME_COLOR_ROLES)[number], AdminMessageKey> = {
  primary: 'builderInspector.role.primary',
  primary_foreground: 'builderInspector.role.primaryForeground',
  accent: 'builderInspector.role.accent',
  accent_foreground: 'builderInspector.role.accentForeground',
  highlight: 'builderInspector.role.highlight',
  sale: 'builderInspector.role.sale',
  heading: 'builderInspector.role.heading',
  text: 'builderInspector.role.text',
  canvas: 'builderInspector.role.canvas',
  surface: 'builderInspector.role.surface',
  border: 'builderInspector.role.border',
}

const HEX = /^#[0-9a-f]{6}$/i

/** A theme colour (`theme:<role>`, follows the theme) or a fixed `#rrggbb`. */
export function ThemeColorField({ label, value, onChange, error }: { label: string; value: string; onChange: (value: string) => void; error?: string }) {
  const t = useT()
  const id = useId()
  const app = useAppDesign()
  const theme = useThemeQuery(!app)
  const appContext = useAppCanvasContext()
  const colors = (app ? appContext.bootstrap.theme.colors : theme.data?.settings.colors) as Record<string, string> | undefined
  const isTheme = value.startsWith('theme:')
  const [hex, setHex] = useState(isTheme ? '' : value)
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    if (!value.startsWith('theme:')) setHex(value)
  }

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1.5 text-sm font-medium">{label}</legend>
      <div role="group" aria-label={t('builderInspector.color.themeColours')} className="flex flex-wrap gap-1.5">
        {THEME_COLOR_ROLES.map((role) => {
          const active = value === `theme:${role}`
          return (
            <button
              key={role}
              type="button"
              title={t('builderInspector.color.follows', { role: t(ROLE_LABELS[role]) })}
              aria-label={t('builderInspector.color.themeColour', { role: t(ROLE_LABELS[role]) })}
              aria-pressed={active}
              onClick={() => onChange(`theme:${role}`)}
              className={cn('flex size-7 items-center justify-center rounded-full border shadow-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/50', active && 'ring-2 ring-primary ring-offset-2')}
              style={{ background: colors?.[role] ?? 'var(--muted)' }}
            >
              {active && <CheckIcon className="size-3.5 mix-blend-difference text-white" aria-hidden />}
            </button>
          )
        })}
      </div>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={t('builderInspector.color.picker', { label })}
          value={HEX.test(hex) ? hex.toLowerCase() : '#000000'}
          onChange={(e) => {
            setHex(e.target.value)
            onChange(e.target.value)
          }}
          className="h-8 w-11 shrink-0 cursor-pointer rounded-lg border border-input bg-transparent p-1 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        <Input
          id={id}
          aria-label={t('builderInspector.color.hex', { label })}
          placeholder={isTheme ? t('builderInspector.color.fromTheme', { role: t(ROLE_LABELS[value.slice(6) as keyof typeof ROLE_LABELS] ?? 'builderInspector.color.theme') }) : '#rrggbb'}
          value={hex}
          maxLength={9}
          spellCheck={false}
          className="font-mono"
          aria-invalid={error ? true : undefined}
          onChange={(e) => {
            setHex(e.target.value)
            if (e.target.value !== '') onChange(e.target.value)
          }}
        />
      </div>
      <FieldError message={error} />
    </fieldset>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Bangla
 * -------------------------------------------------------------------------------------------- */

/**
 * The *বাংলা (Bangla)* section for a node's translatable props (writes `translations.bn`). PB2: while
 * Bangla comes first the inspector swaps the texts, so this box shows and edits the English ones
 * (labelled English, folded until opened).
 */
export function NodeBangla({ fields, translations, onChange, errors }: {
  fields: TranslationField[]
  translations: Translations
  onChange: (translations: Translations) => void
  errors: Errors
}) {
  const banglaFirst = useContext(BanglaFirstContext)
  if (fields.length === 0) return null
  const names = fields.map((f) => f.name)
  const value = readBn(translations, names)
  const bnErrors = Object.fromEntries(names.filter((n) => errors[`translations.bn.${n}`]).map((n) => [n, errors[`translations.bn.${n}`] as string]))
  return (
    <BanglaTranslations
      fields={fields}
      value={value}
      onChange={(next) => onChange(withBangla(translations, { ...readBn(translations, Object.keys(translations.bn ?? {})), ...next }))}
      errors={bnErrors}
      language={banglaFirst ? 'en' : 'bn'}
      defaultOpen={banglaFirst ? false : undefined}
    />
  )
}
