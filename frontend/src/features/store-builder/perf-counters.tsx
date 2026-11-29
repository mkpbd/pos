import { Profiler, type ComponentType } from 'react'

/*
 * B22c (tests only): render counters for the big-page benchmark and the render budget. A test
 * file mocks a module and wraps its component with `profiled` (inside the vi.mock factory, through
 * a dynamic import of this file — it imports nothing of the editor, so there is no cycle).
 */

export type Counter = { commits: number; ms: number }

export const counters: Record<string, Counter> = {}

export function resetCounters() {
  for (const key of Object.keys(counters)) delete counters[key]
}

export function count(id: string, ms = 0) {
  const counter = (counters[id] ??= { commits: 0, ms: 0 })
  counter.commits += 1
  counter.ms += ms
}

/** The component inside a <Profiler>: every commit its subtree takes part in counts once. */
export function profiled<P extends object>(Component: ComponentType<P>, id: string): ComponentType<P> {
  function Profiled(props: P) {
    return (
      <Profiler id={id} onRender={(_id, _phase, actualDuration) => count(id, actualDuration)}>
        <Component {...props} />
      </Profiler>
    )
  }
  return Profiled
}
