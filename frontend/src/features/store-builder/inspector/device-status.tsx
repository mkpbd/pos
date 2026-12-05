import { RotateCcwIcon } from 'lucide-react'
import { useT } from '@/i18n/use-i18n'
import type { Breakpoint } from '@/storefront/builder/types'
import { DEVICE_KEY, DEVICE_OF, type Origin } from './style-model'

/**
 * The per-device indicator of a style value: a filled dot when the value is set for the device
 * being styled (with a reset button: back to the wider device's value, or to the default on
 * desktop), a hollow dot when it is inherited from a wider device, nothing when not set at all.
 */
export function DeviceStatus({ origin, breakpoint, label, inheritsFrom, onReset }: {
  origin: Origin
  /** The breakpoint being edited. */
  breakpoint: Breakpoint
  label: string
  /** Where the value comes from after a reset (null = the default). */
  inheritsFrom: Breakpoint | null
  onReset: () => void
}) {
  const t = useT()
  const device = t(DEVICE_KEY[DEVICE_OF[breakpoint]])
  if (origin.kind === 'default') return null
  if (origin.kind === 'inherited') {
    const from = t(DEVICE_KEY[DEVICE_OF[origin.from]])
    return (
      <span
        role="img"
        data-status="inherited"
        aria-label={t('builderInspector.status.inheritedLabel', { label, from })}
        title={t('builderInspector.status.inheritedTitle', { from, device })}
        className="inline-block size-2 rounded-full border-[1.5px] border-muted-foreground/70"
      />
    )
  }
  const target = inheritsFrom ? t('builderInspector.status.deviceValue', { device: t(DEVICE_KEY[DEVICE_OF[inheritsFrom]]) }) : t('builderInspector.status.default')
  return (
    <>
      <span role="img" data-status="here" aria-label={t('builderInspector.status.setLabel', { label, device })} title={t('builderInspector.status.setTitle', { device })} className="inline-block size-2 rounded-full bg-primary" />
      <button
        type="button"
        aria-label={t('builderInspector.status.resetLabel', { label, target })}
        title={t('builderInspector.status.resetTitle', { target })}
        onClick={onReset}
        className="flex size-6 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 [&_svg]:size-3.5"
      >
        <RotateCcwIcon aria-hidden />
      </button>
    </>
  )
}
