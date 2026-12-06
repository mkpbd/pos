import { useId } from 'react'
import { SlidersHorizontalIcon } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { useT } from '@/i18n/use-i18n'
import type { Device, ResponsiveStyle, Sides } from '@/storefront/builder/types'
import { Segmented } from '../controls'
import { useEaseUi } from './ease-context'

/*
 * B21 Easy mode controls: the switch in the inspector header, the "More options" link that
 * switches to full mode, the Style tab's groups in Easy mode and the S / M / L spacing presets
 * that replace the spacing numbers.
 */

/** "Easy" switch in the inspector header (inside the editor only). */
export function EasyModeSwitch() {
  const { easy, setEasy, available } = useEaseUi()
  const t = useT()
  const id = useId()
  if (!available) return null
  return (
    <span className="flex shrink-0 items-center gap-1.5" title={t('builderTools.easy.title')} data-testid="easy-mode-switch">
      <Switch id={id} size="sm" checked={easy} onCheckedChange={(on) => setEasy(on === true)} aria-describedby={`${id}-hint`} />
      <label htmlFor={id} className="text-xs font-medium">
        {t('builderTools.easy.mode')}
      </label>
      <span id={`${id}-hint`} className="sr-only">
        {t('builderTools.easy.modeHint')}
      </span>
    </span>
  )
}

/** Easy mode: a short line with "More options" (full mode). */
export function MoreOptionsLink({ className }: { className?: string }) {
  const { easy, setEasy, available } = useEaseUi()
  const t = useT()
  if (!available || !easy) return null
  return (
    <p className={className ?? 'flex items-center gap-1.5 text-xs text-muted-foreground'} data-testid="more-options">
      <SlidersHorizontalIcon className="size-3.5 shrink-0" aria-hidden />
      <span>{t('builderTools.easy.main')}</span>
      <button type="button" onClick={() => setEasy(false)} className="font-medium text-primary underline underline-offset-2 outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-ring">
        {t('builderTools.easy.more')}
      </button>
    </p>
  )
}

/** Easy mode: changes apply on every device; a note when this part has its own settings for the device shown. */
export function EasyDeviceNote({ style, device }: { style: ResponsiveStyle | undefined; device: Device }) {
  const own = device === 'mobile' ? style?.mobile ?? style?.tablet : device === 'tablet' ? style?.tablet : undefined
  const hasOwn = own !== undefined && Object.keys(own).length > 0
  const t = useT()
  return (
    <div className="flex flex-col gap-1 rounded-md border border-primary/30 bg-primary/5 p-3" data-testid="easy-device-note">
      <p className="text-sm font-medium">{t('builderTools.easy.everyDevice')}</p>
      <p className="text-xs text-muted-foreground">{t('builderTools.easy.showOnHint')}</p>
      {hasOwn && <p className="text-xs text-muted-foreground">{t(`builderTools.easy.ownSettings.${device}`)}</p>}
    </div>
  )
}

/* ---------------------------------------------------------------------------------------------- */

type Preset = 'none' | 's' | 'm' | 'l'

const PRESET_OPTIONS = [
  { value: 'none', label: 'builderTools.control.none', title: 'builderTools.easy.noSpace' },
  { value: 's', label: 'builderTools.easy.s', title: 'builderTools.easy.small' },
  { value: 'm', label: 'builderTools.easy.m', title: 'builderTools.easy.medium' },
  { value: 'l', label: 'builderTools.easy.l', title: 'builderTools.easy.large' },
] as const

/** Sections, inner rows and columns get roomier steps (top and bottom); elements smaller ones (all sides). */
const BIG: Record<Preset, string> = { none: '0px', s: '24px', m: '48px', l: '96px' }
const SMALL: Record<Preset, string> = { none: '0px', s: '8px', m: '16px', l: '32px' }
const BELOW: Record<Preset, string> = { none: '0px', s: '8px', m: '16px', l: '32px' }

const isBox = (type: string) => type === 'section' || type === 'inner_row' || type === 'column'

function matchPreset(values: Record<Preset, string>, sides: (string | undefined)[]): Preset | undefined {
  return (Object.keys(values) as Preset[]).find((key) => sides.every((side) => side === values[key]))
}

/**
 * Easy mode spacing: "Space inside" (padding) and, for elements, "Space below" (bottom margin) as
 * None / S / M / L. A value set in full mode that matches no step shows no step chosen.
 */
export function SpacingPresets({ nodeType, value, onChange }: {
  nodeType: string
  value: { margin: Sides; padding: Sides }
  onChange: (box: 'margin' | 'padding', sides: Sides) => void
}) {
  const t = useT()
  const options = PRESET_OPTIONS.map((o) => ({ value: o.value as Preset, label: t(o.label), title: t(o.title) }))
  const box = isBox(nodeType)
  const inside = box ? BIG : SMALL
  const padding = value.padding
  const insideSides = box ? [padding.top, padding.bottom] : [padding.top, padding.right, padding.bottom, padding.left]
  return (
    <div className="flex flex-col gap-3" data-testid="spacing-presets">
      <Segmented<Preset>
        label={t('builderTools.easy.inside')}
        tooltip={t(box ? 'builderTools.easy.insideBox' : 'builderTools.easy.insideElement')}
        value={matchPreset(inside, insideSides)}
        options={options}
        onChange={(preset) => {
          const v = inside[preset]
          onChange('padding', box ? { ...padding, top: v, bottom: v } : { top: v, right: v, bottom: v, left: v })
        }}
      />
      {!box && (
        <Segmented<Preset>
          label={t('builderTools.easy.below')}
          tooltip={t('builderTools.easy.belowHelp')}
          value={matchPreset(BELOW, [value.margin.bottom])}
          options={options}
          onChange={(preset) => onChange('margin', { ...value.margin, bottom: BELOW[preset] })}
        />
      )}
    </div>
  )
}
