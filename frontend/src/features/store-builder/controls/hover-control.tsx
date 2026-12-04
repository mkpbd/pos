import type { ReactNode } from 'react'
import { useT } from '@/i18n/use-i18n'
import type { Style } from '@/storefront/builder/types'
import { ColorControl } from './color-control'
import type { PaletteColor } from './color-utils'
import { Segmented } from './primitives'
import { ShadowControl } from './shadow-control'

export type Hover = NonNullable<NonNullable<Style['effects']>['hover']>
export type HoverKey = keyof Hover

/**
 * What changes when a shopper points at (or tabs to) the element: text colour, background,
 * shadow and a small movement (lift / grow; switched off for people who prefer reduced motion).
 */
export function HoverControl({ value, onChange, statusFor, parts = ['transform', 'color', 'background_color', 'shadow'], themeColors, palette }: {
  value: Hover
  onChange: <K extends HoverKey>(key: K, value: Hover[K] | undefined) => void
  statusFor?: (key: HoverKey) => ReactNode
  parts?: readonly HoverKey[]
  themeColors?: Record<string, string>
  palette?: readonly PaletteColor[]
}) {
  const t = useT()
  const show = (key: HoverKey) => parts.includes(key)
  return (
    <div className="flex flex-col gap-3" data-control="hover">
      {show('transform') && (
        <Segmented
          label={t('builderTools.hover.movement')}
          tooltip={t('builderTools.hover.movementHelp')}
          value={value.transform}
          options={[
            { value: 'none', label: t('builderTools.control.none') },
            { value: 'lift', label: t('builderTools.hover.lift') },
            { value: 'grow', label: t('builderTools.hover.grow') },
          ]}
          onChange={(transform) => onChange('transform', transform)}
          status={statusFor?.('transform')}
        />
      )}
      {show('color') && (
        <ColorControl label={t('builderTools.hover.text')} value={value.color ?? null} onChange={(c) => onChange('color', c ?? undefined)} themeColors={themeColors} palette={palette} allowTokens allowAlpha placeholder={t('builderTools.hover.noChange')} status={statusFor?.('color')} />
      )}
      {show('background_color') && (
        <ColorControl label={t('builderTools.hover.background')} value={value.background_color ?? null} onChange={(c) => onChange('background_color', c ?? undefined)} themeColors={themeColors} palette={palette} allowTokens allowAlpha placeholder={t('builderTools.hover.noChange')} status={statusFor?.('background_color')} />
      )}
      {show('shadow') && <ShadowControl label={t('builderTools.hover.shadow')} value={value.shadow} onChange={(s) => onChange('shadow', s)} themeColors={themeColors} palette={palette} status={statusFor?.('shadow')} />}
    </div>
  )
}
