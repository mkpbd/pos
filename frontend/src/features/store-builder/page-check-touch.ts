import type { SmallTarget } from '@/storefront/builder/canvas/protocol'
import { MIN_TAP } from '@/storefront/builder/canvas/touch-targets'
import type { PageCheckIssue } from './page-check'
import { Collector, focus } from './page-check-core'
import { ct } from './builder-text'

/*
 * B22c: the page check's tap-target rule — the links, buttons and fields the canvas drew smaller
 * than 44 × 44 px in Mobile view (its `small-targets` report), one warning per node listing them.
 * Without a report (Mobile view not opened yet) there is nothing to say. Nodes that are gone are skipped.
 */

const WORDS = { link: 'tap.link', button: 'tap.button', field: 'tap.field' } as const satisfies Record<SmallTarget['what'], string>

export function touchTargetIssues(targets: readonly SmallTarget[] | null | undefined, ids: ReadonlySet<string>): PageCheckIssue[] {
  if (!targets?.length) return []
  const byNode = new Map<string, SmallTarget[]>()
  for (const t of targets) if (ids.has(t.id)) byNode.set(t.id, [...(byNode.get(t.id) ?? []), t])
  const out = new Collector()
  for (const [id, list] of byNode) {
    const names = list.map((t) => ct('tap.target', { label: t.label ? ct('tap.label', { label: t.label }) : '', what: ct(WORDS[t.what]), w: String(t.w), h: String(t.h) })).join(', ')
    out.add(
      {
        code: 'small_tap_target',
        severity: 'warning',
        message: ct(list.length === 1 ? 'issue.tapOne' : 'issue.tapMany', { count: String(list.length), min: String(MIN_TAP), names }),
        node_id: id,
        field: null,
        fix: focus(ct('fix.selectIt'), id, null, 'style'),
        details: { targets: list },
      },
      null,
    )
  }
  return out.issues
}
