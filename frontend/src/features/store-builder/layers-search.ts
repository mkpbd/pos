import type { LayerRow } from './layers'

/*
 * B22c: "Find in Layers" — the rows whose name (what Layers shows: the label and its text) or type
 * contains the words typed, plus their ancestors so they show in place; every other row is hidden.
 */

export type LayerSearch = {
  /** Matching row ids in the order shown. */
  matches: string[]
  /** The rows to show: the matches and everything they sit in. */
  shown: ReadonlySet<string>
}

/** Null when nothing is typed (every row shows). */
export function searchLayers(rows: readonly LayerRow[], query: string, nameOf: (row: LayerRow) => string): LayerSearch | null {
  const words = query.trim().toLowerCase()
  if (!words) return null
  const parents = new Map(rows.map((row) => [row.node.id, row.parentId]))
  const matches: string[] = []
  const shown = new Set<string>()
  for (const row of rows) {
    const type = row.node.type
    const text = `${nameOf(row)} ${type} ${type.replace(/_/g, ' ')}`.toLowerCase()
    if (!text.includes(words)) continue
    matches.push(row.node.id)
    for (let id: string | null | undefined = row.node.id; id && !shown.has(id); id = parents.get(id)) shown.add(id)
  }
  return { matches, shown }
}
