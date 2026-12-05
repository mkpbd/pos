/*
 * Building blocks of the inspector forms: link target picker, media chooser (returns the media
 * ref so the canvas can draw it at once), theme colour picker and the Bangla section of a node.
 */

import { useId, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CheckIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { mediaKeys, useMediaLookup, type MediaItem } from '@/features/media/api'
import { MediaPicker, MediaThumb } from '@/features/media/components/media-picker'
import { useLinkTargetsQuery, useThemeQuery } from '@/features/storefront/api'
import { BanglaTranslations } from '@/features/translations/components/bangla-translations'
import { enumLabel } from '@/i18n/labels'
import type { AdminMessageKey } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { readBn, type TranslationField } from '@/features/translations/translations'
import { withBangla, type Translations } from './bangla'
import { api, toPaginated } from '@/lib/api/client'
import { cn } from '@/lib/utils'
import type { MediaRef } from '@/storefront/types'
import { THEME_COLOR_ROLES } from '@/storefront/builder/validate'

export type Errors = Record<string, string>

export function FieldError({ id, message }: { id?: string; message?: string }) {
  return message ? <p id={id} className="text-xs text-destructive">{message}</p> : null
}

/* ----------------------------------------------------------------------------------------------
 * Link target picker
 * -------------------------------------------------------------------------------------------- */

const NONE = 'none'
const CUSTOM = 'custom'

type LinkOption = { key: string; label: string; url: string }

/** Store pages, categories, brands and blog targets as `{key, label, url}`, grouped. */
function useLinkOptions(): { group: string; options: LinkOption[] }[] {
  const t = useT()
  const targets = useLinkTargetsQuery()
  const data = targets.data
  const groups: { group: string; options: LinkOption[] }[] = [
    {
      group: t('builderInspector.link.group.store'),
      options: [
        { key: 'store:home', label: t('builderInspector.link.home'), url: '/' },
        { key: 'store:shop', label: t('builderInspector.link.shop'), url: '/shop' },
        { key: 'store:blog', label: t('builderInspector.link.blog'), url: '/blog' },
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

/**
 * Where a link leads: a store page, category, brand or blog target, or a custom path / URL.
 * Optional links offer "No link" (`null`).
 */
export function LinkField({ label, value, onChange, required = false, error, hint }: {
  label: string
  value: string | null
  onChange: (url: string | null) => void
  required?: boolean
  error?: string
  hint?: string
}) {
  const t = useT()
  const id = useId()
  const groups = useLinkOptions()
  const all = groups.flatMap((g) => g.options)
  const match = value ? all.find((o) => o.url === value) : undefined
  const [custom, setCustom] = useState(() => value !== null && value !== '' && !match)
  const selected = custom || (value !== null && !match) ? CUSTOM : (match?.key ?? (required ? CUSTOM : NONE))
  const messageId = `${id}-message`

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${id}-target`}>{label}</Label>
      <Select
        value={selected}
        onValueChange={(key) => {
          if (key === NONE) {
            setCustom(false)
            return onChange(null)
          }
          if (key === CUSTOM) {
            setCustom(true)
            return onChange(value ?? (required ? '' : null))
          }
          setCustom(false)
          const option = all.find((o) => o.key === key)
          if (option) onChange(option.url)
        }}
      >
        <SelectTrigger id={`${id}-target`} className="w-full" aria-describedby={error || hint ? messageId : undefined}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {!required && <SelectItem value={NONE}>{t('builderInspector.link.none')}</SelectItem>}
          <SelectItem value={CUSTOM}>{t('builderInspector.link.custom')}</SelectItem>
          {groups.map((g) => (
            <SelectGroup key={g.group}>
              <SelectLabel>{g.group}</SelectLabel>
              {g.options.map((o) => <SelectItem key={o.key} value={o.key}>{o.label}</SelectItem>)}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
      {selected === CUSTOM && (
        <Input
          aria-label={t('builderInspector.link.address', { label })}
          placeholder={t('builderInspector.link.placeholder')}
          spellCheck={false}
          maxLength={2048}
          value={value ?? ''}
          aria-invalid={error ? true : undefined}
          onChange={(e) => onChange(e.target.value === '' && !required ? null : e.target.value)}
        />
      )}
      {error ? <FieldError id={messageId} message={error} /> : hint ? <p id={messageId} className="text-xs text-muted-foreground">{hint}</p> : null}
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
  const theme = useThemeQuery()
  const colors = theme.data?.settings.colors as Record<string, string> | undefined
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

/** The *বাংলা (Bangla)* section for a node's translatable props (writes `translations.bn`). */
export function NodeBangla({ fields, translations, onChange, errors }: {
  fields: TranslationField[]
  translations: Translations
  onChange: (translations: Translations) => void
  errors: Errors
}) {
  if (fields.length === 0) return null
  const names = fields.map((f) => f.name)
  const value = readBn(translations, names)
  const bnErrors = Object.fromEntries(names.filter((n) => errors[`translations.bn.${n}`]).map((n) => [n, errors[`translations.bn.${n}`] as string]))
  return <BanglaTranslations fields={fields} value={value} onChange={(next) => onChange(withBangla(translations, { ...readBn(translations, Object.keys(translations.bn ?? {})), ...next }))} errors={bnErrors} />
}
