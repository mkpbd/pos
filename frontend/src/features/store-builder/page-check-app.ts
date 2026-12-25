import { needsOf, wholePart } from '@/features/app-designs/define-page'
import { translate } from '@/i18n/use-i18n'
import { APP_PART_TYPE, readAppFields } from '@/storefront/builder/app/app-parts'
import { appPageOf } from './app-document'
import { appPartOf, partEntry, placedParts } from './app-parts-edit'
import { ct } from './builder-text'
import type { PageCheckInput, PageCheckIssue } from './page-check'
import { Collector, focus } from './page-check-core'
import { findNode } from './tree'

/*
 * U1: the check panel's rules of an application page's design. The parts the page cannot do
 * without have to be there, once, shown to everyone on every device (the server refuses to publish
 * it otherwise: the same codes, so its issues merge with these); a part or a column the page does
 * not have any more is named, because it shows nothing.
 */

export function runAppPageCheck(input: PageCheckInput): PageCheckIssue[] {
  const page = appPageOf({ kind: 'app', key: input.document.key ?? '' })
  if (!page) return []
  const out = new Collector()
  const placed = placedParts(input.content)
  const problem = (code: string, message: string, id: string, part: string) =>
    out.add({ code, severity: 'error', message, node_id: id, field: null, fix: focus(ct('fix.selectIt'), id, null), details: { part } }, null)

  const placedAs = (id: string | undefined) => placed.filter((entry) => entry.part?.page.id === page.id && entry.part.id === id)
  const whole = wholePart(page)
  const needs = needsOf(page, (id) => placedAs(id).length > 0)
  for (const [id, part] of Object.entries(page.parts)) {
    const name = translate(part.label)
    const found = placedAs(id)
    // The page as a whole has every part in it already.
    const once = id === whole || placedAs(whole).length === 0 ? 1 : 0
    for (const extra of found.slice(once)) problem('APP_PART_DUPLICATE', ct('issue.appPartTwice', { name }), extra.id, id)
    if (!needs.includes(id)) continue
    const first = found[0]
    if (!first) {
      out.add(
        // `field` tells two missing parts apart: neither has an element.
        { code: 'APP_PART_MISSING', severity: 'error', message: ct('issue.appPartMissing', { name }), node_id: null, field: id, fix: { kind: 'insert', label: ct('fix.addIt'), type: APP_PART_TYPE, part: id }, details: { part: id } },
        null,
      )
    } else if (first.hidden) problem('APP_PART_HIDDEN', ct('issue.appPartHidden', { name }), first.id, id)
    else if (first.conditional) problem('APP_PART_CONDITIONAL', ct('issue.appPartConditional', { name }), first.id, id)
  }

  for (const entry of placed) {
    if (entry.part?.page.id !== page.id) {
      out.add(
        { code: 'APP_PART_GONE', severity: 'error', message: ct('issue.appPartGone'), node_id: entry.id, field: null, fix: { kind: 'apply', label: ct('fix.delete'), node_id: entry.id, action: { type: 'delete' } } },
        null,
      )
      continue
    }
    const node = findNode(input.content, entry.id)?.node
    const known = entry.part.definition.fields ?? {}
    const earlier = Object.values(known).flatMap((field) => field.was ?? [])
    const gone = readAppFields((node as { props?: { fields?: unknown } } | undefined)?.props?.fields).filter((field) => !Object.hasOwn(known, field.id) && !earlier.includes(field.id))
    if (gone.length > 0) {
      const names = gone.map((field) => field.label || field.id).join(', ')
      out.add({ code: 'APP_FIELD_GONE', severity: 'tip', message: ct('issue.appFieldGone', { part: translate(entry.part.definition.label), names }), node_id: entry.id, field: null, fix: null, details: { fields: gone.map((field) => field.id) } }, null)
    }
  }
  return out.issues
}

/** Whether the page's own title (its main heading) shows in the design. */
export const showsPageTitle = (input: PageCheckInput): boolean =>
  placedParts(input.content).some((entry) => {
    const title = entry.hidden ? null : partEntry(findNode(input.content, entry.id)?.node as Parameters<typeof appPartOf>[0], 'title')
    return title !== null && !title.field.hidden
  })
