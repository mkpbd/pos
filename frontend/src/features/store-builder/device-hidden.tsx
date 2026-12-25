import { EyeOffIcon } from 'lucide-react'
import { useT } from '@/i18n/use-i18n'
import { useDesignT } from './app-design-context'
import type { Rect } from '@/storefront/builder/canvas/protocol'
import type { Device } from '@/storefront/builder/types'

/*
 * R15: a node set not to show on a device (Advanced → Show on) stays on the editor canvas in that
 * device's view, faded and outlined (compileStyles' `markHidden`), with a tag in the editor's overlay
 * in its top-right corner (where left-aligned words leave room; under a "Who sees this" badge when
 * the node has one); its Layers row is marked too. Shoppers' pages leave it out as before.
 */

type AnyNode = { id: string; visibility?: Partial<Record<Device, unknown>> | null; columns?: { elements: AnyNode[] }[] }

const LABEL_KEYS = {
  desktop: 'builderEditor.deviceHidden.desktop',
  tablet: 'builderEditor.deviceHidden.tablet',
  mobile: 'builderEditor.deviceHidden.mobile',
} as const

/** The nodes not shown on `device`, outermost only (what they hold goes with them). */
export function hiddenOnDevice(sections: readonly unknown[], device: Device): string[] {
  const out: string[] = []
  const walk = (node: AnyNode) => {
    if (typeof node !== 'object' || node === null) return
    if (node.visibility && node.visibility[device] === false) return void out.push(node.id)
    for (const column of node.columns ?? []) (column.elements ?? []).forEach(walk)
  }
  ;(sections as AnyNode[]).forEach(walk)
  return out
}

/** Whether the node itself is set not to show on `device`. */
export function isHiddenOn(node: { visibility?: Partial<Record<Device, unknown>> | null }, device: Device): boolean {
  return node.visibility?.[device] === false
}

/** The canvas tags, in the editor's overlay (canvas pixels × scale). `below`: nodes with a "Who sees this" badge in that corner. */
export function DeviceHiddenBadges({ ids, device, rects, scale, hide, below }: { ids: readonly string[]; device: Device; rects: Record<string, Rect>; scale: number; hide?: string | null; below?: ReadonlySet<string> }) {
  const t = useDesignT()
  const label = t(LABEL_KEYS[device])
  return (
    <>
      {ids.map((id) => {
        const r = rects[id]
        if (!r || r.h <= 0 || id === hide) return null
        return (
          <span
            key={id}
            data-testid={`device-hidden-${id}`}
            title={t('builderEditor.deviceHidden.hint')}
            className="absolute flex max-w-56 -translate-x-full items-center gap-1 truncate rounded-sm bg-neutral-700 px-1.5 py-0.5 text-[11px] leading-4 font-medium text-white shadow-sm"
            style={{ left: Math.max(0, (r.x + r.w) * scale - 4), top: Math.max(0, r.y * scale + (below?.has(id) ? 26 : 4)) }}
          >
            <EyeOffIcon className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{label}</span>
          </span>
        )
      })}
    </>
  )
}

/** The Layers row's mark: an icon, the tag and hint as its name and tooltip. */
export function DeviceHiddenMark({ node, device }: { node: { visibility?: Partial<Record<Device, unknown>> | null }; device: Device }) {
  const t = useT()
  if (!isHiddenOn(node, device)) return null
  const label = t(LABEL_KEYS[device])
  return (
    <span role="img" aria-label={label} title={`${label}. ${t('builderEditor.deviceHidden.hint')}`} className="inline-flex shrink-0 text-muted-foreground" data-testid="layer-device-hidden">
      <EyeOffIcon className="size-3.5" aria-hidden />
    </span>
  )
}
