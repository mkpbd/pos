import { lazy, Suspense, useId, useState, type ReactNode } from 'react'
import { ChevronDownIcon, CopyIcon, LanguagesIcon } from 'lucide-react'
import { FormField } from '@/components/common/form-field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { banglaHelp, bnLabel, countTranslated, plainText, type BnValues, type TranslationField } from '@/features/translations/translations'
import { useT } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'
import { cn } from '@/lib/utils'

/** Loaded on demand: editors without rich-text fields (promotions, shipping, payments) skip TipTap. */
const RichTextEditor = lazy(() => import('@/features/content/components/rich-text-editor').then((m) => ({ default: m.RichTextEditor })))

type Props = {
  /** The entity's translatable fields with their English values. */
  fields: readonly TranslationField[]
  value: BnValues
  onChange: (next: BnValues) => void
  /** Keyed by field name ("title"), e.g. from bnErrors() or rhfBnErrors(). */
  errors?: Record<string, string | undefined>
  disabled?: boolean
  /** Starts expanded; by default only when something is translated already. */
  defaultOpen?: boolean
  /** CE1: offer "Start from English": the English text goes into every empty Bangla field, to translate in place. */
  copyFromEnglish?: boolean
  /** CE3: more actions next to "Start from English" (e.g. "Translate with AI"). */
  actions?: ReactNode
  className?: string
  /**
   * PB2: the box's own language. `en` = the same box for the English texts when Bangla is edited
   * first (page builder): `fields[].base` then holds the Bangla texts and `value` the English ones.
   */
  language?: 'bn' | 'en'
}

function counter(value: string, max: number | undefined): string | undefined {
  return max === undefined ? undefined : `${value.length}/${max}`
}

/**
 * The "বাংলা (Bangla)" section of a content editor: one Bangla input per translatable field, with
 * the English text as placeholder (or hint for rich text), the base field's limits and counters,
 * and `lang="bn"` so browsers pick Bangla fonts, keyboards and spelling. Collapsed until opened,
 * unless something is translated already; opens by itself when a Bangla field has an error.
 */
export function BanglaTranslations({ fields, value, onChange, errors = {}, disabled = false, defaultOpen, copyFromEnglish = false, actions, className, language = 'bn' }: Props) {
  const english = language === 'en'
  const ids = useId()
  const t = useT()
  const names = fields.map((f) => f.name)
  const translated = countTranslated(value, names)
  const [open, setOpen] = useState(defaultOpen ?? translated > 0)
  const errorSignature = names.filter((n) => errors[n]).join(',')
  const [seenErrors, setSeenErrors] = useState('')
  if (errorSignature !== seenErrors) {
    setSeenErrors(errorSignature)
    if (errorSignature) setOpen(true)
  }
  const set = (name: string, text: string) => onChange({ ...value, [name]: text })
  const copyable = copyFromEnglish ? fields.filter((f) => f.base?.trim() && !(value[f.name] ?? '').trim()) : []
  const copyEnglish = () => onChange({ ...value, ...Object.fromEntries(copyable.map((f) => [f.name, f.base ?? ''])) })
  const panelId = `${ids}-panel`
  const status = translated === 0 ? t('translations.status.none') : translated === fields.length ? t('translations.status.all') : t('translations.status.some', { count: translated, total: fields.length })

  return (
    <section aria-labelledby={`${ids}-heading`} className={cn('rounded-md border', errorSignature && 'border-destructive/60', className)}>
      <h3 id={`${ids}-heading`} className="text-sm font-semibold">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onClick={() => setOpen((o) => !o)}
          className="flex w-full items-center gap-2 rounded-md p-3 text-left outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <LanguagesIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="flex-1">
            {english ? t('translations.en.section') : <><span lang="bn">বাংলা</span> {t('translations.section')}</>}
          </span>
          <Badge variant={translated === 0 ? 'outline' : 'soft'} className="font-normal">{status}</Badge>
          <ChevronDownIcon className={cn('size-4 shrink-0 transition-transform', open && 'rotate-180')} aria-hidden />
        </button>
      </h3>
      {open && (
        <div id={panelId} className="flex flex-col gap-4 border-t p-3">
          <p className="text-sm text-muted-foreground">
            {english ? t('translations.en.shownTo') : <>{rich(t('translations.shownTo'), { bangla: <span lang="bn">বাংলা</span> })} {banglaHelp()}</>}
          </p>
          {(copyable.length > 0 || actions) && !disabled && (
            <div className="flex flex-wrap items-center gap-2">
              {actions}
              {copyable.length > 0 && (
                <>
                  <Button type="button" size="sm" variant="outline" onClick={copyEnglish}>
                    <CopyIcon data-icon="inline-start" /> {t('translations.copyEnglish')}
                  </Button>
                  <span className="text-xs text-muted-foreground">{t('translations.copyEnglishHint')}</span>
                </>
              )}
            </div>
          )}
          {fields.map((field) => {
            const id = `${ids}-${field.name}`
            const text = value[field.name] ?? ''
            const error = errors[field.name]
            const label = english ? t('translations.en.inEnglish', { label: field.label }) : bnLabel(field.label)
            const base = field.base?.trim() ? field.base : null

            if (field.kind === 'rich') {
              const other = plainText(base)
              const hintId = `${id}-hint`
              return (
                <div key={field.name} className="flex flex-col gap-1.5">
                  <Label htmlFor={id}>{label}</Label>
                  <Suspense fallback={<div className="min-h-48 animate-pulse rounded-md border bg-muted/40" aria-hidden />}>
                    <RichTextEditor id={id} lang={language} label={label} value={text} onChange={(html) => set(field.name, html)} invalid={!!error} disabled={disabled} blocks={field.blocks} />
                  </Suspense>
                  {error ? (
                    <p id={hintId} className="text-sm text-destructive">{error}</p>
                  ) : (
                    <p id={hintId} className="text-sm text-muted-foreground">{other ? <>{t(english ? 'translations.en.bangla' : 'translations.english')} <span className="italic">{other}</span></> : t(english ? 'translations.en.noBangla' : 'translations.noEnglish')}</p>
                  )}
                </div>
              )
            }

            const hint = [counter(text, field.max), base ? null : t(english ? 'translations.en.noBangla' : 'translations.noEnglish')].filter(Boolean).join(' · ') || undefined
            const common = {
              lang: language,
              value: text,
              placeholder: base ?? undefined,
              maxLength: field.max,
              disabled,
              onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(field.name, e.target.value),
            }
            return (
              <FormField key={field.name} label={label} error={error} hint={hint}>
                {field.kind === 'textarea' ? <Textarea rows={field.rows ?? 2} {...common} /> : <Input {...common} />}
              </FormField>
            )
          })}
        </div>
      )}
    </section>
  )
}

/** A single Bangla input for compact editors (menu item labels). */
export function BanglaInput({ label, base, value, onChange, max, error, disabled, className }: {
  /** Accessible name, e.g. "Item 1 Bangla label". */
  label: string
  base?: string | null
  value: string
  onChange: (value: string) => void
  max?: number
  error?: string
  disabled?: boolean
  className?: string
}) {
  const id = useId()
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <Input
        id={id}
        lang="bn"
        aria-label={label}
        placeholder={base?.trim() ? `বাংলা: ${base}` : 'বাংলা'}
        title={`${label}. ${banglaHelp()}`}
        value={value}
        maxLength={max}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {error && <p id={`${id}-error`} className="text-sm text-destructive">{error}</p>}
    </div>
  )
}
