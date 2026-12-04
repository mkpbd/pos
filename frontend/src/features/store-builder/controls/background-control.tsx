import type { ReactNode } from 'react'
import { Switch } from '@/components/ui/switch'
import { translate, useT } from '@/i18n/use-i18n'
import type { Background, BackgroundPosition, Gradient } from '@/storefront/builder/types'
import type { MediaRef } from '@/storefront/types'
import { ImageChooser } from '../inspector/fields'
import { ColorControl } from './color-control'
import type { PaletteColor } from './color-utils'
import { ControlLabel } from './control-label'
import { GradientControl } from './gradient-control'
import { DEFAULT_OVERLAY_COLOR, DEFAULT_OVERLAY_GRADIENT, switchBackgroundType } from './model'
import { Segmented, SelectControl } from './primitives'

const position = (value: BackgroundPosition): { value: BackgroundPosition; label: string } => ({
  value,
  get label() {
    return translate(`builderTools.position.${value}`)
  },
})

const POSITIONS = (['center', 'top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'] as const).map(position)

/**
 * A background: none, a colour, a gradient or an image from the media library (position, size,
 * repeat), with an optional overlay colour or gradient on top (for readable text on photos).
 */
export function BackgroundControl({ label: labelProp, value, onChange, themeColors, palette, status, tooltip, allowImage = true }: {
  label?: string
  value: Background | undefined
  /** `media`: the image just chosen, so the canvas can draw it at once. */
  onChange: (value: Background, media?: Record<string, MediaRef>) => void
  themeColors?: Record<string, string>
  palette?: readonly PaletteColor[]
  status?: ReactNode
  tooltip?: string
  allowImage?: boolean
}) {
  const t = useT()
  const label = labelProp ?? t('builderTools.bg.background')
  const type = value?.type
  const set = (patch: Partial<Background>, media?: Record<string, MediaRef>) => onChange({ ...(value ?? { type: 'none' }), ...patch } as Background, media)
  const overlayKind = value?.overlay === undefined ? 'none' : typeof value.overlay === 'string' ? 'color' : 'gradient'
  const image = value?.image

  return (
    <div className="flex flex-col gap-3" data-control="background">
      <ControlLabel label={label} tooltip={tooltip} status={status} />
      <Segmented
        label={t('builderTools.control.typeOf', { label })}
        hideLabel
        value={type}
        options={[
          { value: 'none', label: t('builderTools.control.none') },
          { value: 'color', label: t('builderTools.bg.colour') },
          { value: 'gradient', label: t('builderTools.bg.gradient') },
          ...(allowImage ? [{ value: 'image' as const, label: t('builderTools.bg.image') }] : []),
        ]}
        onChange={(next) => onChange(switchBackgroundType(value, next))}
      />

      {type === 'color' && (
        <ColorControl label={t('builderTools.control.colourOf', { label })} value={value?.color ?? null} onChange={(color) => color && set({ color })} themeColors={themeColors} palette={palette} allowTokens allowAlpha />
      )}
      {type === 'gradient' && <GradientControl label={t('builderTools.control.gradientOf', { label })} value={value?.gradient} onChange={(gradient) => set({ gradient })} themeColors={themeColors} palette={palette} />}
      {type === 'image' && (
        <div className="flex flex-col gap-3">
          <ImageChooser
            title={t('builderTools.bg.choose')}
            value={image?.media_id ?? null}
            onChange={(id, ref) => {
              if (!id) {
                const next: Background = { type: 'image', ...(value?.overlay ? { overlay: value.overlay } : {}) }
                return onChange(next)
              }
              set({ image: { media_id: id, position: image?.position ?? 'center', size: image?.size ?? 'cover', repeat: image?.repeat ?? false } }, ref ? { [ref.id]: ref } : undefined)
            }}
          />
          {image && (
            <>
              <SelectControl label={t('builderTools.bg.focus')} value={image.position} options={POSITIONS} onChange={(position) => set({ image: { ...image, position } })} tooltip={t('builderTools.bg.focusHelp')} />
              <Segmented
                label={t('builderTools.bg.fit')}
                value={image.size}
                options={[
                  { value: 'cover', label: t('builderTools.bg.fill'), title: t('builderTools.bg.fillTitle') },
                  { value: 'contain', label: t('builderTools.bg.fit'), title: t('builderTools.bg.fitTitle') },
                  { value: 'auto', label: t('builderTools.bg.original'), title: t('builderTools.bg.originalTitle') },
                ]}
                onChange={(size) => set({ image: { ...image, size } })}
              />
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={image.repeat} onCheckedChange={(repeat) => set({ image: { ...image, repeat } })} aria-label={t('builderTools.bg.repeat')} />
                {t('builderTools.bg.repeatTile')}
              </label>
            </>
          )}
        </div>
      )}

      {(type === 'image' || type === 'gradient') && (
        <div className="flex flex-col gap-2 rounded-md border p-2">
          <Segmented
            label={t('builderTools.bg.overlay')}
            tooltip={t('builderTools.bg.overlayHelp')}
            value={overlayKind}
            options={[
              { value: 'none', label: t('builderTools.control.none') },
              { value: 'color', label: t('builderTools.bg.colour') },
              { value: 'gradient', label: t('builderTools.bg.gradient') },
            ]}
            onChange={(kind) => {
              if (!value) return
              const { overlay: _old, ...rest } = value
              void _old
              if (kind === 'none') return onChange(rest as Background)
              onChange({ ...rest, overlay: kind === 'color' ? DEFAULT_OVERLAY_COLOR : DEFAULT_OVERLAY_GRADIENT } as Background)
            }}
          />
          {overlayKind === 'color' && (
            <ColorControl label={t('builderTools.bg.overlayColour')} value={value?.overlay as string} onChange={(c) => c && set({ overlay: c })} themeColors={themeColors} palette={palette} allowTokens allowAlpha />
          )}
          {overlayKind === 'gradient' && (
            <GradientControl label={t('builderTools.bg.overlayGradient')} value={value?.overlay as Gradient} onChange={(g) => set({ overlay: g })} themeColors={themeColors} palette={palette} />
          )}
        </div>
      )}
    </div>
  )
}
