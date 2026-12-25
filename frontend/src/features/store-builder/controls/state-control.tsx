import type { ReactNode } from 'react'
import { useT } from '@/i18n/use-i18n'
import type { Style } from '@/storefront/builder/types'
import { ColorControl } from './color-control'
import type { PaletteColor } from './color-utils'
import { Segmented, SliderControl } from './primitives'

type Effects = NonNullable<Style['effects']>
export type Pressed = NonNullable<Effects['pressed']>
export type Disabled = NonNullable<Effects['disabled']>
export type StateKey = keyof Pressed | keyof Disabled

type StateProps<V> = {
  value: V
  onChange: <K extends keyof V>(key: K, value: V[K] | undefined) => void
  statusFor: (key: keyof V & string, label: string) => ReactNode
  themeColors?: Record<string, string>
  palette?: readonly PaletteColor[]
}

function StateColors<V extends { color?: string; background_color?: string }>({ value, onChange, statusFor, themeColors, palette }: StateProps<V>) {
  const t = useT()
  const common = { themeColors, palette, allowTokens: true, allowAlpha: true, allowClear: true, placeholder: t('builderTools.hover.noChange') }
  return (
    <>
      <ColorControl label={t('builderTools.state.background')} value={value.background_color ?? null} onChange={(c) => onChange('background_color', c ?? undefined)} status={statusFor('background_color' as keyof V & string, t('builderTools.state.background'))} {...common} />
      <ColorControl label={t('builderTools.state.text')} value={value.color ?? null} onChange={(c) => onChange('color', c ?? undefined)} status={statusFor('color' as keyof V & string, t('builderTools.state.text'))} {...common} />
    </>
  )
}

/** U3: how a button looks while it is pressed: its colours and a small movement (none for people who prefer reduced motion). */
export function PressedControl(props: StateProps<Pressed>) {
  const t = useT()
  const { value, onChange, statusFor } = props
  return (
    <div className="flex flex-col gap-3" data-control="pressed">
      <Segmented
        label={t('builderTools.state.movement')}
        value={value.transform}
        options={[
          { value: 'none', label: t('builderTools.control.none') },
          { value: 'down', label: t('builderTools.state.down') },
          { value: 'shrink', label: t('builderTools.state.shrink') },
        ]}
        onChange={(transform) => onChange('transform', transform)}
        status={statusFor('transform', t('builderTools.state.movement'))}
      />
      <StateColors {...props} />
    </div>
  )
}

/** U3: how buttons and fields look while they can't be used: their colours and how see-through they are. */
export function DisabledControl(props: StateProps<Disabled>) {
  const t = useT()
  const { value, onChange, statusFor } = props
  return (
    <div className="flex flex-col gap-3" data-control="disabled">
      <StateColors {...props} />
      <SliderControl
        label={t('builderInspector.style.opacity')}
        value={value.opacity === undefined ? undefined : Math.round(value.opacity * 100)}
        placeholder={60}
        min={0}
        max={100}
        step={5}
        format={(n) => `${n} %`}
        onChange={(n) => onChange('opacity', Math.round(n) / 100)}
        status={statusFor('opacity', t('builderInspector.style.opacity'))}
      />
    </div>
  )
}
