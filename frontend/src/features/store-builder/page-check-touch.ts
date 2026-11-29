import type { SmallTarget } from '@/storefront/builder/canvas/protocol'
import { MIN_TAP } from '@/storefront/builder/canvas/touch-targets'
import type { PageCheckIssue } from './page-check'
import { Collector, focus } from './page-check-core'

/*
 * B22c: the page check's tap-target rule — the links, buttons and fields the canvas drew smaller
 * than 44 × 44 px in Mobile view (its `small-targets` report), one warning per node listing them.
 * Without a report (Mobile view not opened yet) there is nothing to say. Nodes that are gone are skipped.
 */

const WORDS: Record<SmallTarget['what'], string> = { link: 'link', button: 'button', field: 'field' }

export function touchTargetIssues(targets: readonly SmallTarget[] | null | undefined, ids: ReadonlySet<string>): PageCheckIssue[] {
  if (!targets?.length) return []
  const byNode = new Map<string, SmallTarget[]>()
  for (const t of targets) if (ids.has(t.id)) byNode.set(t.id, [...(byNode.get(t.id) ?? []), t])
  const out = new Collector()
  for (const [id, list] of byNode) {
    const names = list.map((t) => `${t.label ? `“${t.label}” ` : ''}${WORDS[t.what]} (${t.w} × ${t.h} px)`).join(', ')
    out.add(
      {
        code: 'small_tap_target',
        severity: 'warning',
        message: `On phones ${list.length === 1 ? 'this is' : `these ${list.length} are`} smaller than ${MIN_TAP} × ${MIN_TAP} px and hard to tap with a finger: ${names}. Give ${list.length === 1 ? 'it' : 'them'} more padding or a bigger text size on Mobile.`,
        node_id: id,
        field: null,
        fix: focus('Select it', id, null, 'style'),
        details: { targets: list },
      },
      null,
    )
  }
  return out.issues
}
