/*
 * D1 Theme → "Dark mode" (theme `dark_mode`): off (today's light store), follow the shopper's phone
 * or computer setting, or follow it and let shoppers switch with a sun / moon button in the header.
 * The dark colours are derived from the theme's own (storefront/theme.ts darkThemeColors); a small
 * preview shows them with their readability checks. Saved with the draft, live on publish.
 */

import { Badge } from '@/components/ui/badge'
import { FoldCard, FoldHead } from '@/components/common/fold-card'
import { PageFields, PageItem } from '@/components/common/page-part'
import { CardContent, CardHeader } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { AdminMessageKey } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { darkThemeColors } from '@/storefront/dark-palette'
import { DARK_MODES, type DarkMode, type ThemeColors } from '@/storefront/types'
import { contrastRatio, meetsAA } from '../contrast'
import { effectiveColor, type ThemeFormValues } from '../theme-form'

const MODE_LABELS: Record<DarkMode, { label: AdminMessageKey; hint: AdminMessageKey }> = {
  off: { label: 'storeTheme.darkMode.off', hint: 'storeTheme.darkMode.off.hint' },
  auto: { label: 'storeTheme.darkMode.auto', hint: 'storeTheme.darkMode.auto.hint' },
  toggle: { label: 'storeTheme.darkMode.toggle', hint: 'storeTheme.darkMode.toggle.hint' },
}

/** The form's colours as the store reads them (roles left on "same as" take their source). */
function themeColors(colors: ThemeFormValues['colors']): ThemeColors {
  return {
    ...colors,
    button: effectiveColor(colors, 'button'),
    button_foreground: effectiveColor(colors, 'button_foreground'),
    link: effectiveColor(colors, 'link'),
    button_hover: colors.button_hover ?? null,
  }
}

type Props = { value: DarkMode; onChange: (value: DarkMode) => void; colors: ThemeFormValues['colors']; disabled: boolean; className?: string }

export function DarkModeCard({ value, onChange, colors, disabled, className }: Props) {
  const t = useT()
  const dark = value === 'off' ? null : darkThemeColors(themeColors(colors))
  const pairs = dark
    ? [
        { label: t('storeTheme.pair.body'), foreground: dark.text, background: dark.surface },
        { label: t('storeTheme.pair.headings'), foreground: dark.heading, background: dark.surface },
        { label: t('storeTheme.pair.button'), foreground: dark['button-foreground'], background: dark.button },
        { label: t('storeTheme.pair.links'), foreground: dark.link, background: dark.canvas },
        { label: t('storeTheme.darkMode.salePrice'), foreground: dark.sale, background: dark.surface },
      ]
    : []
  return (
    <FoldCard id="theme-dark" className={className} data-testid="dark-mode-card">
      <CardHeader>
        <FoldHead title={t('storeTheme.darkMode.title')} description={t('storeTheme.darkMode.description')} />
      </CardHeader>
      <PageFields as={CardContent} className="grid gap-4 sm:grid-cols-2">
        <PageItem id="mode">
          {(words) => (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="dark-mode">{words(t('storeTheme.darkMode.label'))}</Label>
              <Select value={value} onValueChange={(next) => onChange(next as DarkMode)} disabled={disabled}>
                <SelectTrigger id="dark-mode" className="w-full" aria-describedby="dark-mode-hint"><SelectValue /></SelectTrigger>
                <SelectContent>{DARK_MODES.map((mode) => <SelectItem key={mode} value={mode}>{t(MODE_LABELS[mode].label)}</SelectItem>)}</SelectContent>
              </Select>
              <p id="dark-mode-hint" className="text-sm text-muted-foreground">{t(MODE_LABELS[value].hint)}</p>
              {dark && <p className="text-sm text-muted-foreground">{t('storeTheme.darkMode.note')}</p>}
            </div>
          )}
        </PageItem>
        {dark && (
          <PageItem id="preview">{(words) => <div className="flex flex-col gap-2" data-testid="dark-mode-preview">
            <p className="text-sm font-medium">{words(t('storeTheme.darkMode.preview'))}</p>
            {/* The derived dark colours themselves: a store sample, so they are shown as they are. */}
            <div className="flex flex-col gap-2 rounded-md border p-3" style={{ background: dark.canvas, borderColor: dark.border }} aria-hidden>
              <div className="flex flex-col gap-1 rounded-md p-3" style={{ background: dark.surface }}>
                <span className="font-semibold" style={{ color: dark.heading }}>{t('storeTheme.darkMode.sampleHeading')}</span>
                <span className="text-sm" style={{ color: dark.text }}>{t('storeTheme.darkMode.sampleText')}</span>
                <span className="flex items-center gap-3 pt-1">
                  <span className="rounded-full px-3 py-1 text-sm font-semibold" style={{ background: dark.button, color: dark['button-foreground'] }}>{t('storeTheme.darkMode.sampleButton')}</span>
                  <span className="text-sm underline" style={{ color: dark.link }}>{t('storeTheme.darkMode.sampleLink')}</span>
                  <span className="text-sm font-semibold" style={{ color: dark.sale }}>৳ 990</span>
                </span>
              </div>
            </div>
            <ul className="flex flex-col gap-1 text-sm" aria-label={t('storeTheme.darkMode.checks')}>
              {pairs.map((pair) => {
                const ratio = contrastRatio(pair.foreground, pair.background)
                const pass = meetsAA(ratio)
                return (
                  <li key={pair.label} className="flex items-center justify-between gap-2">
                    <span>{pair.label} {ratio ? `${ratio.toFixed(1)}:1` : '—'}</span>
                    <Badge variant={pass ? 'success' : 'warning'}>{t(pass ? 'storeTheme.aaPass' : 'storeTheme.belowAa')}</Badge>
                  </li>
                )
              })}
            </ul>
          </div>}</PageItem>
        )}
      </PageFields>
    </FoldCard>
  )
}
