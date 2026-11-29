/*
 * B22c: every `render` message reaches the canvas as a fresh copy (postMessage clones it), so an
 * edit of one heading looked like a new page: every section was cleaned, drawn and styled again.
 * `stableFrame` keeps the previous frame's objects wherever the new frame holds equal values
 * (sections one by one, by id; data, media, pending, the device order …), so the renderer's
 * memoized sections skip what didn't change. Equal means the same JSON; a section that changed in
 * any way is the new object, so the canvas always ends up drawing exactly what was sent.
 */

const json = new WeakMap<object, string>()

function text(value: object): string {
  let cached = json.get(value)
  if (cached === undefined) {
    cached = JSON.stringify(value)
    json.set(value, cached)
  }
  return cached
}

/** `previous` when it holds the same values as `next` (JSON), else `next`. */
export function keepSame<T>(previous: T, next: T): T {
  if (previous === next) return previous
  if (typeof previous !== 'object' || previous === null || typeof next !== 'object' || next === null) return next
  return text(previous) === text(next) ? previous : next
}

/** The sections of `next`, each one the previous object of the same id when unchanged; the list itself is `previous` when nothing changed. */
export function stableList<T extends { id?: unknown }>(previous: readonly T[] | undefined, next: T[]): T[] {
  if (!Array.isArray(previous) || !Array.isArray(next)) return next
  const byId = new Map<unknown, T>()
  for (const item of previous) if (item && typeof item === 'object') byId.set(item.id, item)
  let same = previous.length === next.length
  const list = next.map((item, index) => {
    const before = item && typeof item === 'object' ? byId.get(item.id) : undefined
    const kept = before === undefined ? item : keepSame(before, item)
    if (kept !== previous[index]) same = false
    return kept
  })
  return same ? (previous as T[]) : list
}

type FrameLike = {
  sections: { id?: unknown }[]
  data?: unknown
  media?: unknown
  pending?: unknown
  errors?: unknown
  device_order?: unknown
  scroll_progress?: unknown
  popup?: unknown
  product?: unknown
}

/** The new frame with every part that didn't change kept from the previous frame (see above). */
export function stableFrame<F extends FrameLike>(previous: F | null, next: F): F {
  if (!previous) return next
  return {
    ...next,
    sections: stableList(previous.sections, next.sections),
    data: keepSame(previous.data, next.data),
    media: keepSame(previous.media, next.media),
    pending: keepSame(previous.pending, next.pending),
    errors: keepSame(previous.errors, next.errors),
    device_order: keepSame(previous.device_order, next.device_order),
    scroll_progress: keepSame(previous.scroll_progress, next.scroll_progress),
    popup: keepSame(previous.popup, next.popup),
    product: keepSame(previous.product, next.product),
  }
}
