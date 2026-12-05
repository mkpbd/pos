import { useSyncExternalStore } from 'react'

/** B23b: the canvas's fit scale for the toolbar's zoom readout (one editor at a time; only the readout redraws). */
let canvasZoom = 1
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function setCanvasZoom(scale: number) {
  if (scale === canvasZoom) return
  canvasZoom = scale
  for (const listener of listeners) listener()
}

export function useCanvasZoom(): number {
  return useSyncExternalStore(subscribe, () => canvasZoom)
}
