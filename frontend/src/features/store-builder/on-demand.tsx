/* oxlint-disable react/only-export-components -- onDemand() makes components; no fast-refresh boundary needed here. */
import { lazy, Suspense, useState, type ComponentType, type ReactNode } from 'react'

/*
 * B23a: parts of the editor that load on first use, in their own chunk (dialogs, side panels, the
 * command box, per-element inspector forms), so opening the editor downloads only what it shows.
 */

/**
 * A component fetched the first time it renders. Until then `fallback` shows (a dialog: nothing;
 * a panel: a skeleton of its size). Instances mounted after the code arrived render straight away;
 * an instance never switches between the two, so its state is kept.
 */
export function onDemand<P extends object>(load: () => Promise<ComponentType<P>>, fallback: ReactNode = null) {
  let loaded: ComponentType<P> | null = null
  let pending: Promise<ComponentType<P>> | null = null
  const preload = () =>
    (pending ??= load().then(
      (component) => (loaded = component),
      (error: unknown) => {
        pending = null // a failed download (network, a new deploy) is tried again next time
        throw error
      },
    ))
  const Lazy = lazy(() => preload().then((component) => ({ default: component })))

  function OnDemand(props: P) {
    const [ready] = useState(() => loaded)
    if (ready) {
      const Ready = ready
      return <Ready {...props} />
    }
    return (
      <Suspense fallback={fallback}>
        <Lazy {...props} />
      </Suspense>
    )
  }
  return Object.assign(OnDemand, { preload })
}

/** R14: runs `task` once the browser is idle (at the latest after 3 s; without requestIdleCallback after 1.5 s). Returns the cancel. */
export function whenIdle(task: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(task, { timeout: 3000 })
    return () => window.cancelIdleCallback(handle)
  }
  const handle = window.setTimeout(task, 1500)
  return () => window.clearTimeout(handle)
}

/** Renders `children` from the first time `when` is true, then keeps them mounted: a dialog's code loads when it first opens. */
export function Later({ when, children }: { when: boolean; children: ReactNode }) {
  const [seen, setSeen] = useState(when)
  if (when && !seen) setSeen(true)
  return seen || when ? children : null
}

/** A grey block keeping the room a loading panel or form will take. */
export function LoadingBlock({ className = 'm-4 h-40' }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-muted/60 ${className}`} aria-hidden data-testid="on-demand-loading" />
}
