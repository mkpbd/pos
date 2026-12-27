import { useContext, useId, type ReactNode } from 'react'
import { QueryClientContext } from '@tanstack/react-query'
import { CheckIcon, PlusIcon, RotateCcwIcon, Trash2Icon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { FoldCard, FoldHead } from '@/components/common/fold-card'
import { InDesignOrder, PageItem, PageLayout, PagePart } from '@/components/common/page-part'
import { CardContent, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ColorControl, ControlLabel, Swatch } from '@/features/store-builder/controls'
import {
  BUTTON_STYLES,
  MAX_PALETTE_COLORS,
  useStoreFonts,
  type PaletteEntry,
  type ThemeColor,
  type ThemeRoleColor,
  type ThemeSettings,
  type ThemeTypeScale,
} from '@/features/storefront/api'
import { contrastRatio, meetsAA } from '@/features/storefront/contrast'
import { colorValues, COLOR_LABELS, contrastPairs, effectiveColor, PALETTE_NAME_MAX, typographyValues, type ThemeFormValues } from '@/features/storefront/theme-form'
import type { AdminMessageKey } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import { fontStack } from '@/storefront/fonts'
import { TYPE_DEFAULTS, TYPE_LIMITS, typeSamples } from '@/storefront/type-scale'
import { CustomFonts } from './custom-fonts'
import { RangeField } from './range-field'
import { TypographyFields } from './typography-fields'
import { applyPalette, BUTTON_LABELS, BUTTON_RADII, HEADING_WEIGHTS, paletteMatches, paletteText, PREDEFINED_PALETTES, withColor } from './theme-options'

type Colors = ThemeFormValues['colors']
type Role = ThemeColor | ThemeRoleColor

export type GlobalStylesPanelProps = {
  /** The theme document; only its colours, palette, typography and shape are edited here. */
  settings: ThemeSettings
  onChange(next: ThemeSettings): void
  disabled?: boolean
  /** Validation messages by path (`colors.primary`, `typography.body_size`, `palette.0.name`). */
  errors?: Record<string, string | undefined>
  /** `page`: each group is a card (the Theme page); `drawer`: stacked groups (the builder's Site styles drawer). */
  variant?: 'page' | 'drawer'
}

/** What each colour role paints, in plain words: `storeTheme.roleHelp.<role>`. */
const roleHelp = (role: Role): AdminMessageKey => `storeTheme.roleHelp.${role}`

/** The roles in the order the owner reads them (spec §3). */
const MAIN_ROLES: Role[] = ['primary', 'accent', 'canvas', 'surface', 'text', 'heading', 'button', 'button_foreground', 'button_hover', 'border', 'link', 'sale', 'highlight']

const ON_COLOURED = ['primary_foreground', 'accent_foreground'] as const

/** Which background each text colour is checked against. */
const CONTRAST_WITH: Partial<Record<Role, Role>> = {
  text: 'surface',
  heading: 'surface',
  button_foreground: 'button',
  link: 'canvas',
  primary_foreground: 'primary',
  accent_foreground: 'accent',
}

/** Shown while a B3 role follows another one (message keys). */
const ROLE_PLACEHOLDERS: Partial<Record<ThemeRoleColor, AdminMessageKey>> = {
  button: 'storeTheme.rolePlaceholder.button',
  button_foreground: 'storeTheme.rolePlaceholder.button_foreground',
  button_hover: 'storeTheme.rolePlaceholder.button_hover',
  link: 'storeTheme.rolePlaceholder.link',
}

/** The type scale's sample rows (storefront/type-scale.ts labels them in English) in the admin's language. */
const SAMPLE_LABELS: Record<string, AdminMessageKey> = {
  'Page & section titles': 'storeTheme.sample.titles',
  Headings: 'storeTheme.sample.headings',
  'Small headings': 'storeTheme.sample.smallHeadings',
  'Body text': 'storeTheme.sample.body',
  'Small text': 'storeTheme.sample.small',
}

/**
 * Global styles (B3): the theme's colour roles, the store palette, eight ready-made palettes,
 * fonts, the type scale, button shape and card radius. Value in, value out — the Theme page
 * saves it as the draft; the store builder's Site styles drawer previews it on the canvas.
 */
export function GlobalStylesPanel({ settings, onChange, disabled = false, errors = {}, variant = 'page' }: GlobalStylesPanelProps) {
  const t = useT()
  const colors = colorValues(settings.colors)
  const typography = typographyValues(settings.typography)
  const palette = settings.palette ?? []
  const { shape } = settings

  const setColors = (next: Colors) => onChange({ ...settings, colors: next })
  const setTypography = (next: Partial<ThemeFormValues['typography']>) => onChange({ ...settings, typography: { ...typography, ...next } })
  const setPalette = (next: PaletteEntry[]) => onChange({ ...settings, palette: next })
  const setShape = (next: Partial<ThemeSettings['shape']>) => onChange({ ...settings, shape: { ...shape, ...next } })

  const resolved = Object.fromEntries(MAIN_ROLES.concat(ON_COLOURED).map((role) => [role, effectiveColor(colors, role)])) as Record<Role, string>

  const colorControl = (role: Role) => {
    const optional = role in ROLE_PLACEHOLDERS
    const placeholder = ROLE_PLACEHOLDERS[role as ThemeRoleColor]
    const against = CONTRAST_WITH[role]
    return (
      <PageItem key={role} id={role}>{(words) => <div className="flex flex-col gap-1" data-testid={`role-${role}`}>
        <ColorControl
          label={words(t(COLOR_LABELS[role]))}
          value={colors[role] ?? null}
          onChange={(value) => {
            if (value === null && !optional) return
            setColors(withColor(colors, role, value))
          }}
          themeColors={resolved}
          palette={palette}
          allowClear={optional}
          placeholder={placeholder ? t(placeholder) : undefined}
          tooltip={t(roleHelp(role))}
          contrastWith={against ? resolved[against] : undefined}
          disabled={disabled}
        />
        {errors[`colors.${role}`] && <p className="text-sm text-destructive">{errors[`colors.${role}`]}</p>}
      </div>}</PageItem>
    )
  }

  return (
    <PageLayout className={cn('flex flex-col', variant === 'page' ? 'gap-3 sm:gap-6' : 'gap-0 divide-y')} data-testid="global-styles">
      <PagePart id="palettes"><Group id="theme-palettes" variant={variant} title={t('storeTheme.palettes.title')} description={t('storeTheme.palettes.description')}>
        <div role="group" aria-label={t('storeTheme.palettes.title')} className="grid grid-cols-2 gap-2 @lg:grid-cols-4">
          {PREDEFINED_PALETTES.map((p) => {
            const active = paletteMatches(colors, p)
            const text = paletteText(t, p)
            return (
              <button
                key={p.key}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                aria-label={t('storeTheme.palettes.use', { name: text.name })}
                title={text.description}
                onClick={() => setColors(applyPalette(colors, p))}
                className={cn(
                  'flex flex-col gap-2 rounded-lg border bg-card p-2.5 text-left text-sm outline-none transition hover:border-primary/60 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60',
                  active && 'border-primary ring-2 ring-primary/30',
                )}
              >
                <span className="flex h-8 overflow-hidden rounded-md border" aria-hidden style={{ background: p.colors.canvas }}>
                  {(['primary', 'accent', 'heading', 'highlight', 'sale'] as const).map((role) => (
                    <span key={role} className="flex-1" style={{ background: p.colors[role] }} />
                  ))}
                </span>
                <span className="flex items-center justify-between gap-1 font-medium">
                  {text.name}
                  {active && <CheckIcon className="size-4 text-primary" aria-hidden />}
                </span>
              </button>
            )
          })}
        </div>
      </Group></PagePart>

      <PagePart id="colours"><Group id="theme-colours" variant={variant} title={t('storeTheme.colours.title')} description={t('storeTheme.colours.description')}>
        <div className="grid gap-4 @lg:grid-cols-2"><InDesignOrder>{MAIN_ROLES.map((role) => colorControl(role))}</InDesignOrder></div>
        <PageItem id="on_coloured" stays={ON_COLOURED.some((role) => errors[`colors.${role}`])}>
          {(words) => (
            <details className="group rounded-md border px-3 py-2">
              <summary className="cursor-pointer text-sm font-medium">{words(t('storeTheme.colours.onColoured'))}</summary>
              <div className="mt-3 grid gap-4 pb-1 @lg:grid-cols-2">{ON_COLOURED.map((role) => colorControl(role))}</div>
            </details>
          )}
        </PageItem>
        <PageItem id="readability">{(words) => <ContrastChecks colors={colors} title={words(t('storeTheme.contrast.title'))} />}</PageItem>
      </Group></PagePart>

      <PagePart id="store_palette"><Group id="theme-store-palette" variant={variant} title={t('storeTheme.storePalette.title')} description={t('storeTheme.storePalette.description', { max: MAX_PALETTE_COLORS })}>
        <PaletteEditor palette={palette} onChange={setPalette} disabled={disabled} suggestion={colors.primary} errors={errors} />
      </Group></PagePart>

      <PagePart id="fonts"><Group id="theme-fonts" variant={variant} title={t('storeTheme.fonts.title')} description={t('storeTheme.fonts.description')}>
        <FontsSection typography={typography} onChange={setTypography} disabled={disabled} errors={errors} />
      </Group></PagePart>

      <PagePart id="sizes"><Group
        id="theme-sizes"
        variant={variant}
        title={t('storeTheme.sizes.title')}
        description={t('storeTheme.sizes.description')}
        action={
          <PageItem id="reset">
            {(words) => (
              <Button type="button" variant="ghost" size="sm" disabled={disabled || isDefaultScale(typography)} onClick={() => setTypography({ ...TYPE_DEFAULTS })}>
                <RotateCcwIcon data-icon="inline-start" /> {words(t('storeTheme.sizes.reset'))}
              </Button>
            )}
          </PageItem>
        }
      >
        <TypeScaleControls typography={typography} onChange={setTypography} disabled={disabled} errors={errors} />
        <PageItem id="preview"><TypePreview typography={typography} colors={resolved} fonts={typography} buttonStyle={shape.button_style} /></PageItem>
      </Group></PagePart>

      <PagePart id="buttons"><Group id="theme-buttons" variant={variant} title={t('storeTheme.buttons.title')}>
        <div className="grid gap-4 @lg:grid-cols-2">
          <InDesignOrder>
          <PageItem id="button_style">{(words) => <div className="flex flex-col gap-1.5">
            <ControlLabel label={words(t('storeTheme.buttons.shape'))} tooltip={t('storeTheme.buttons.shape.tip')} />
            <div role="radiogroup" aria-label={words(t('storeTheme.buttons.shape'))} className="flex gap-2">
              {BUTTON_STYLES.map((style) => (
                <button
                  key={style}
                  type="button"
                  role="radio"
                  aria-checked={shape.button_style === style}
                  disabled={disabled}
                  onClick={() => setShape({ button_style: style })}
                  className={cn(
                    'flex flex-1 flex-col items-center gap-1.5 rounded-md border px-2 py-2 text-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60',
                    shape.button_style === style && 'border-primary ring-2 ring-primary/30',
                  )}
                >
                  <span aria-hidden className="h-5 w-12" style={{ background: resolved.button, borderRadius: BUTTON_RADII[style] }} />
                  {BUTTON_LABELS[style] ? t(BUTTON_LABELS[style]) : style}
                </button>
              ))}
            </div>
          </div>}</PageItem>
          <PageItem id="card_radius">{(words) => <RangeField
            label={words(t('storeTheme.buttons.radius'))}
            tooltip={t('storeTheme.buttons.radius.tip')}
            value={shape.card_radius}
            min={0}
            max={24}
            step={1}
            format={(v) => `${v} px`}
            disabled={disabled}
            error={errors['shape.card_radius']}
            onChange={(card_radius) => setShape({ card_radius })}
          />}</PageItem>
          </InDesignOrder>
        </div>
      </Group></PagePart>
    </PageLayout>
  )
}

/** `id`: where the theme page's menu jumps to. */
function Group({ id, variant, title, description, action, children }: { id: string; variant: 'page' | 'drawer'; title: string; description?: string; action?: ReactNode; children: ReactNode }) {
  if (variant === 'page') {
    return (
      <FoldCard id={id} className="@container">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div className="flex flex-col gap-1.5">
            <FoldHead title={title} description={description} />
          </div>
          {action}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">{children}</CardContent>
      </FoldCard>
    )
  }
  return (
    <section className="@container flex flex-col gap-3 py-4 first:pt-0" aria-label={title}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold">{title}</h3>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

function ContrastChecks({ colors, title }: { colors: Colors; title: string }) {
  const t = useT()
  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-sm font-medium">{title}</h4>
      <ul className="flex flex-col gap-1.5 text-sm" aria-label={t('storeTheme.contrast.list')}>
        {contrastPairs({ colors }).map((pair) => {
          const ratio = contrastRatio(pair.foreground, pair.background)
          const pass = meetsAA(ratio)
          return (
            <li key={pair.label} className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <span className="inline-flex size-6 items-center justify-center rounded border text-xs font-semibold" style={{ color: pair.foreground, background: pair.background }} aria-hidden>
                  Aa
                </span>
                {pair.label}
              </span>
              <span className="flex items-center gap-2">
                <span className="text-muted-foreground tabular-nums">{ratio ? `${ratio.toFixed(1)}:1` : '—'}</span>
                <Badge variant={pass ? 'success' : 'warning'}>{t(pass ? 'storeTheme.aaPass' : 'storeTheme.belowAa')}</Badge>
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function PaletteEditor({ palette, onChange, disabled, suggestion, errors }: { palette: PaletteEntry[]; onChange: (next: PaletteEntry[]) => void; disabled: boolean; suggestion: string; errors: Record<string, string | undefined> }) {
  const t = useT()
  const update = (index: number, entry: Partial<PaletteEntry>) => onChange(palette.map((c, i) => (i === index ? { ...c, ...entry } : c)))
  const full = palette.length >= MAX_PALETTE_COLORS

  return (
    <div className="flex flex-col gap-3">
      {palette.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('storeTheme.storePalette.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-3" aria-label={t('storeTheme.storePalette.list')}>
          {palette.map((entry, index) => {
            const nameError = errors[`palette.${index}.name`]
            const hexError = errors[`palette.${index}.hex`]
            return (
              <li key={index} className="grid grid-cols-[1fr_auto] items-end gap-2 @lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                <div className="col-span-2 flex flex-col gap-1.5 @lg:col-span-1">
                  <Label htmlFor={`palette-name-${index}`}>{t('storeTheme.storePalette.name', { n: index + 1 })}</Label>
                  <Input id={`palette-name-${index}`} value={entry.name} maxLength={PALETTE_NAME_MAX} disabled={disabled} aria-invalid={nameError ? true : undefined} onChange={(e) => update(index, { name: e.target.value })} />
                  {nameError && <p className="text-sm text-destructive">{nameError}</p>}
                </div>
                <div className="flex flex-col gap-1">
                  <ColorControl label={t('storeTheme.storePalette.colour', { n: index + 1 })} value={entry.hex} onChange={(hex) => hex && update(index, { hex })} allowAlpha disabled={disabled} />
                  {hexError && <p className="text-sm text-destructive">{hexError}</p>}
                </div>
                <Button type="button" variant="ghost" size="icon" disabled={disabled} aria-label={t('storeTheme.storePalette.remove', { name: entry.name || t('storeTheme.storePalette.colourLower', { n: index + 1 }) })} onClick={() => onChange(palette.filter((_, i) => i !== index))}>
                  <Trash2Icon />
                </Button>
              </li>
            )
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <PageItem id="add_colour">
          {(words) => (
            <Button type="button" variant="outline" size="sm" className="self-start" disabled={disabled || full} onClick={() => onChange([...palette, { name: t('storeTheme.storePalette.colour', { n: palette.length + 1 }), hex: suggestion.toLowerCase() }])}>
              <PlusIcon data-icon="inline-start" /> {words(t('storeTheme.storePalette.add'))}
            </Button>
          )}
        </PageItem>
        {palette.length > 0 && (
          <span className="flex items-center gap-1" aria-hidden>
            {palette.map((c, i) => (
              <Swatch key={i} color={c.hex} />
            ))}
          </span>
        )}
        {full && <span className="text-sm text-muted-foreground">{t('storeTheme.storePalette.full', { max: MAX_PALETTE_COLORS })}</span>}
      </div>
      {errors.palette && <p className="text-sm text-destructive">{errors.palette}</p>}
    </div>
  )
}

export { RangeField }

type FontsProps = { typography: Typography; onChange: (next: Partial<Typography>) => void; disabled: boolean; errors: Record<string, string | undefined> }

/**
 * B10: the font pickers, plus the store's uploaded fonts where the API is at hand (the panel is
 * also drawn on its own, e.g. in tests, without a query client: then only the built-in fonts).
 */
function FontsSection(props: FontsProps) {
  const client = useContext(QueryClientContext)
  return client ? <ConnectedFonts {...props} /> : <TypographyFields {...props} typography={props.typography} custom={[]} />
}

function ConnectedFonts(props: FontsProps) {
  const fonts = useStoreFonts()
  const custom = fonts.data?.fonts ?? []
  return (
    <>
      <TypographyFields {...props} custom={custom} />
      <PageItem id="own_fonts"><CustomFonts data={fonts.data} loading={fonts.isPending} disabled={props.disabled} /></PageItem>
    </>
  )
}

type Typography = ThemeFormValues['typography']

function isDefaultScale(typography: Typography): boolean {
  return (Object.keys(TYPE_DEFAULTS) as (keyof ThemeTypeScale)[]).every((key) => typography[key] === TYPE_DEFAULTS[key])
}

/** Rounds slider values to their step (floating point steps such as 0.01 drift). */
const snap = (value: number, step: number) => Number((Math.round(value / step) * step).toFixed(3))

function TypeScaleControls({ typography, onChange, disabled, errors }: { typography: Typography; onChange: (next: Partial<Typography>) => void; disabled: boolean; errors: Record<string, string | undefined> }) {
  const t = useT()
  const range = (key: keyof ThemeTypeScale) => ({ ...TYPE_LIMITS[key], value: typography[key], disabled, error: errors[`typography.${key}`], onChange: (v: number) => onChange({ [key]: snap(v, TYPE_LIMITS[key].step) }) })
  const weightId = useId()
  const byDefault = (value: string) => t('storeTheme.sizes.default', { value })

  return (
    <div className="grid gap-4 @lg:grid-cols-2">
      <InDesignOrder>
      <PageItem id="body_size">{(words) => <RangeField label={words(t('storeTheme.sizes.body'))} tooltip={t('storeTheme.sizes.body.tip')} format={(v) => `${v} px`} hint={byDefault('16 px')} {...range('body_size')} />}</PageItem>
      <PageItem id="heading_scale">{(words) => <RangeField label={words(t('storeTheme.sizes.scale'))} tooltip={t('storeTheme.sizes.scale.tip')} format={(v) => `× ${v.toFixed(2)}`} hint={byDefault('× 1.25')} {...range('heading_scale')} />}</PageItem>
      <PageItem id="line_height">{(words) => <RangeField label={words(t('storeTheme.sizes.lineHeight'))} tooltip={t('storeTheme.sizes.lineHeight.tip')} format={(v) => v.toFixed(2)} hint={byDefault('1.50')} {...range('line_height')} />}</PageItem>
      <PageItem id="mobile_scale">{(words) => <RangeField label={words(t('storeTheme.sizes.mobile'))} tooltip={t('storeTheme.sizes.mobile.tip')} format={(v) => `${Math.round(v * 100)} %`} hint={byDefault('100 %')} {...range('mobile_scale')} />}</PageItem>
      <PageItem id="letter_spacing">{(words) => <RangeField label={words(t('storeTheme.sizes.spacing'))} tooltip={t('storeTheme.sizes.spacing.tip')} format={(v) => `${Number(v.toFixed(3))} em`} hint={byDefault('0 em')} {...range('letter_spacing')} />}</PageItem>
      <PageItem id="heading_weight">{(words) => <div className="flex flex-col gap-1.5">
        <ControlLabel label={words(t('storeTheme.sizes.weight'))} htmlFor={weightId} tooltip={t('storeTheme.sizes.weight.tip')} />
        <Select value={String(typography.heading_weight)} onValueChange={(v) => onChange({ heading_weight: Number(v) })} disabled={disabled}>
          <SelectTrigger id={weightId} className="w-full" aria-label={words(t('storeTheme.sizes.weight'))}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {HEADING_WEIGHTS.map((w) => (
              <SelectItem key={w.value} value={String(w.value)}>
                <span style={{ fontWeight: w.value }}>{t(w.label)}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {errors['typography.heading_weight'] && <p className="text-sm text-destructive">{errors['typography.heading_weight']}</p>}
      </div>}</PageItem>
      </InDesignOrder>
    </div>
  )
}

/** A miniature of the scale in the theme's fonts and colours, with the sizes it produces. */
function TypePreview({ typography, colors, fonts, buttonStyle }: { typography: Typography; colors: Record<Role, string>; fonts: Pick<Typography, 'heading_font' | 'body_font'>; buttonStyle: string }) {
  const t = useT()
  const samples = typeSamples(typography)
  const shift = typography.heading_weight - 700
  const headingFont = fontStack(fonts.heading_font)
  const bodyFont = fontStack(fonts.body_font)
  const spacing = typography.letter_spacing === 0 ? undefined : `${typography.letter_spacing}em`
  const [title, heading] = samples

  return (
    <div className="grid gap-4 @lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="flex flex-col gap-2 overflow-hidden rounded-lg border p-4" style={{ background: colors.canvas, color: colors.text, fontFamily: bodyFont }} data-testid="type-preview" aria-label={t('storeTheme.preview.label')} role="img">
        <span style={{ fontFamily: headingFont, color: colors.heading, fontSize: title?.desktop, fontWeight: Math.min(900, 800 + shift), letterSpacing: spacing, lineHeight: 1.15 }}>{t('storeTheme.preview.title')}</span>
        <span style={{ fontFamily: headingFont, color: colors.heading, fontSize: heading?.desktop, fontWeight: Math.min(900, 700 + shift), letterSpacing: spacing, lineHeight: 1.3 }}>{t('storeTheme.preview.heading')}</span>
        <p style={{ fontSize: samples[3]?.desktop, lineHeight: typography.line_height }}>
          {t('storeTheme.preview.body')} <span style={{ color: colors.link, textDecoration: 'underline' }}>{t('storeTheme.preview.link')}</span>
        </p>
        <span className="self-start px-4 py-2 text-xs font-bold tracking-wide uppercase" style={{ background: colors.button, color: colors.button_foreground, borderRadius: BUTTON_RADII[buttonStyle] }}>
          {t('storeTheme.preview.button')}
        </span>
      </div>
      <table className="self-start text-sm">
        <caption className="sr-only">{t('storeTheme.sizes.title')}</caption>
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th scope="col" className="pb-1 font-medium">{t('storeTheme.preview.text')}</th>
            <th scope="col" className="pb-1 text-right font-medium">{t('storeTheme.preview.desktop')}</th>
            <th scope="col" className="pb-1 text-right font-medium">{t('storeTheme.preview.phone')}</th>
          </tr>
        </thead>
        <tbody>
          {samples.map((s) => (
            <tr key={s.label}>
              <th scope="row" className="py-0.5 pr-2 text-left font-normal">{SAMPLE_LABELS[s.label] ? t(SAMPLE_LABELS[s.label]!) : s.label}</th>
              <td className="py-0.5 text-right tabular-nums">{s.desktop} px</td>
              <td className="py-0.5 text-right tabular-nums">{s.phone} px</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
