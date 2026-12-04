import { errorMessage } from '@/i18n/api-errors'
import { translate } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { BANGLA_FONTS, effectiveBanglaFonts, FONT_INFO, fontStack, isBuiltInFont, isCustomFontKey, LATIN_BODY_FONTS, LATIN_HEADING_FONTS, toCustomFonts, type BuiltInFontKey } from '@/storefront/fonts'
import type { FontRole, StoreFont } from '@/features/storefront/api'

/*
 * B10 typography (spec §3), the pure part of the font pickers and the uploaded fonts card: the
 * options of each picker (built-in fonts for English, fonts that also write Bangla, the store's
 * own fonts), names in plain words, and the upload checks the server makes (woff2, 500 KB, four
 * fonts, a name).
 */

/** What each built-in font looks like, in a few words (English; the pickers show `storeTheme.fontHint.<key>`). */
export const FONT_HINTS: Record<BuiltInFontKey, string> = {
  baloo: 'rounded, playful',
  poppins: 'geometric',
  playfair: 'serif, elegant',
  jost: 'clean, modern',
  system: 'the device’s own font',
  'hind-siliguri': 'clear, everyday',
  'noto-sans-bengali': 'neutral, very readable',
  'anek-bangla': 'modern, compact',
  'tiro-bangla': 'classic, bookish',
  'baloo-da-2': 'rounded, friendly',
}

export type FontPickerRole = 'heading' | 'body' | 'bangla_heading' | 'bangla_body'

export type FontOption = { value: string; label: string; hint: string; stack: string; bengali: boolean; custom: boolean }
export type FontGroup = { label: string; options: FontOption[] }

function builtIn(key: BuiltInFontKey): FontOption {
  const info = FONT_INFO[key]
  const hint = translate(`storeTheme.fontHint.${key}`)
  return { value: key, label: info.label, hint: info.bengali ? translate('storeTheme.font.writesBangla', { hint }) : hint, stack: info.stack, bengali: info.bengali, custom: false }
}

function uploaded(font: StoreFont, fonts: readonly StoreFont[]): FontOption {
  return { value: font.key, label: font.name, hint: translate('storeTheme.font.yourFont', { range: weightRange(font.weight_min, font.weight_max) }), stack: fontStack(font.key, fonts), bengali: true, custom: true }
}

/** The options of a picker, grouped. Bangla pickers offer the Bangla fonts and the store's own fonts. */
export function fontGroups(role: FontPickerRole, custom: readonly StoreFont[] = []): FontGroup[] {
  const groups: FontGroup[] = []
  if (role === 'heading' || role === 'body') {
    const latin = role === 'heading' ? LATIN_HEADING_FONTS : LATIN_BODY_FONTS
    groups.push({ label: translate('storeTheme.font.group.english'), options: latin.map(builtIn) })
  }
  groups.push({ label: translate(role === 'heading' || role === 'body' ? 'storeTheme.font.group.both' : 'storeTheme.font.group.bangla'), options: BANGLA_FONTS.map(builtIn) })
  if (custom.length > 0) groups.push({ label: translate('storeTheme.font.group.yours'), options: custom.map((font) => uploaded(font, custom)) })
  return groups
}

/** A font key in plain words (an uploaded font by its name; a deleted one says so). */
export function fontName(key: string | null | undefined, custom: readonly StoreFont[] = []): string {
  if (isBuiltInFont(key)) return FONT_INFO[key].label
  if (isCustomFontKey(key)) return custom.find((font) => font.key === key)?.name ?? translate('storeTheme.font.deleted')
  return translate('storeTheme.font.system')
}

/** The CSS stack of a key for previews (uploaded fonts need their @font-face, see useFontFaces). */
export function previewStack(key: string | null | undefined, custom: readonly StoreFont[] = []): string {
  return fontStack(key, custom)
}

type TypographyFonts = { heading_font: string; body_font: string; bangla_heading_font?: string | null; bangla_body_font?: string | null }

/** The font Bangla text gets while a Bangla picker is on "Automatic" (the server's rule). */
export function automaticBanglaFont(role: 'bangla_heading' | 'bangla_body', typography: TypographyFonts, custom: readonly StoreFont[] = []): string {
  const fonts = effectiveBanglaFonts({ ...typography, bangla_heading_font: null, bangla_body_font: null } as Parameters<typeof effectiveBanglaFonts>[0], toCustomFonts(custom))
  return role === 'bangla_heading' ? fonts.heading : fonts.body
}

/** The font Bangla text gets in effect (the chosen one, else the automatic one). */
export function effectiveBanglaFont(role: 'bangla_heading' | 'bangla_body', typography: TypographyFonts, custom: readonly StoreFont[] = []): string {
  const fonts = effectiveBanglaFonts(typography as Parameters<typeof effectiveBanglaFonts>[0], toCustomFonts(custom))
  return role === 'bangla_heading' ? fonts.heading : fonts.body
}

/* ----------------------------------------------------------------------------------------------
 * Uploaded fonts
 * -------------------------------------------------------------------------------------------- */

export const FONT_WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900] as const
/** A weight's name in the admin's language ("400" → "Regular"). */
export const weightName = (weight: (typeof FONT_WEIGHTS)[number]) => translate(`storeTheme.weight.${weight}`)

export function weightRange(min: number, max: number): string {
  return min === max ? String(min) : `${min}–${max}`
}

export function fileSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

const FONT_ROLES: readonly FontRole[] = ['heading', 'body', 'bangla_heading', 'bangla_body']
const roleWords = (role: FontRole) => (FONT_ROLES.includes(role) ? translate(`storeTheme.usage.${role}`) : role)

/** "Used for headings and Bangla text (live store and draft)", or null when not in use. */
export function usageText(font: Pick<StoreFont, 'used_by' | 'roles'>): string | null {
  if (font.used_by.length === 0) return null
  const roles = font.roles.map(roleWords)
  const where = translate(font.used_by.includes('live_theme') && font.used_by.includes('theme_draft') ? 'storeTheme.usage.both' : font.used_by.includes('live_theme') ? 'storeTheme.usage.live' : 'storeTheme.usage.draft')
  const list = roles.length > 1 ? translate('storeTheme.usage.and', { list: roles.slice(0, -1).join(', '), last: roles[roles.length - 1]! }) : (roles[0] ?? translate('storeTheme.usage.theme'))
  return translate('storeTheme.usage.text', { list, where })
}

export type FontUploadForm = { name: string; file: File | null; weight_min: number; weight_max: number }
export type FontUploadErrors = Partial<Record<'name' | 'file' | 'weight_max' | 'form', string>>

export const FONT_NAME_MAX = 60

/** The checks the server makes, before uploading (the server checks again, including the file's content). */
export function checkFontUpload(form: FontUploadForm, limits: { count: number; limit: number; maxBytes: number }, existing: readonly StoreFont[] = []): FontUploadErrors {
  const errors: FontUploadErrors = {}
  const name = form.name.trim()
  if (limits.count >= limits.limit) errors.form = translate('storeTheme.fontCheck.limit', { limit: limits.limit })
  if (name === '') errors.name = translate('storeTheme.fontCheck.name')
  else if (name.length > FONT_NAME_MAX) errors.name = translate('storeTheme.fontCheck.nameLong', { max: FONT_NAME_MAX })
  else if (existing.some((font) => font.name.trim().toLowerCase() === name.toLowerCase())) errors.name = translate('storeTheme.fontCheck.nameTaken')
  if (!form.file) errors.file = translate('storeTheme.fontCheck.file')
  else if (!/\.woff2$/i.test(form.file.name)) errors.file = translate('storeTheme.fontCheck.woff2')
  else if (form.file.size > limits.maxBytes) errors.file = translate('storeTheme.fontCheck.size', { size: fileSize(form.file.size), max: fileSize(limits.maxBytes) })
  if (form.weight_max < form.weight_min) errors.weight_max = translate('storeTheme.fontCheck.weights')
  return errors
}

/** A failed upload in plain words, with the field it belongs to. */
export function fontUploadError(error: unknown): FontUploadErrors {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'INVALID_FONT':
        return { file: translate('storeTheme.fontError.invalid') }
      case 'FONT_LIMIT_REACHED':
        return { form: translate('storeTheme.fontError.limit', { limit: (error.details.limit as number | undefined) ?? 4 }) }
      case 'FONT_DUPLICATE':
        return { file: translate('storeTheme.fontError.duplicate') }
      case 'VALIDATION_FAILED': {
        const fields = error.fieldErrors
        const out: FontUploadErrors = {}
        if (fields.name?.[0]) out.name = fields.name[0]
        if (fields.file?.[0]) out.file = fields.file[0]
        if (fields.weight_max?.[0] || fields.weight_min?.[0]) out.weight_max = fields.weight_max?.[0] ?? fields.weight_min?.[0]
        return Object.keys(out).length > 0 ? out : { form: errorMessage(error) }
      }
    }
    return { form: errorMessage(error) }
  }
  return { form: error instanceof Error ? error.message : translate('storeTheme.fontError.upload') }
}

/** A refused delete in plain words. */
export function fontDeleteError(error: unknown): string {
  if (error instanceof ApiError && error.code === 'FONT_IN_USE') {
    const roles = Array.isArray(error.details.roles) ? (error.details.roles as FontRole[]) : []
    const usedBy = Array.isArray(error.details.used_by) ? (error.details.used_by as StoreFont['used_by']) : []
    return translate('storeTheme.fontError.inUseText', { usage: usageText({ roles, used_by: usedBy }) ?? translate('storeTheme.fontError.inUse') })
  }
  return error instanceof Error ? errorMessage(error) : translate('storeTheme.fontError.delete')
}
