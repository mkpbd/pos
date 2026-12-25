import { documentContext, elementMeta } from '@/storefront/builder/registry'
import type { BuilderContent } from '@/storefront/builder/types'
import { BANGLA_STARTING_TEXTS, STARTING_PROPS } from './inspector/create-element'
import { untranslatedEntries } from './inspector/ai-writer-model'
import type { BuilderNode } from './inspector/types'
import { ct, ctFor } from './builder-text'
import { Collector, focus, isObj, label, list, str, type Obj, type Place, type StyledNode } from './page-check-core'
import type { PageCheckFix, PageCheckInput } from './page-check'
import { TEMPLATE_SAMPLE_QUOTES } from './page-check-quotes'

/*
 * B24b: what must not go live by mistake (run from ./page-check.ts):
 *  - `sample_text`: a heading, text, quote or notice that still says its starting text ("Your
 *    heading", "আপনার শিরোনাম", …: the registry defaults and the editor's English and Bangla
 *    starting texts) — in its own text or its Bangla;
 *  - `sample_reviews`: a testimonials element still showing a built-in template's made-up customer
 *    quotes (the list of those quotes: ./page-check-quotes.ts, kept in step with the template
 *    files by its test) — "don't publish fake reviews";
 *  - `countdown_ended`: a countdown whose fixed end has passed, or whose promotion has ended (the
 *    canvas data says `expired`);
 *  - `bangla_missing` (store with Bangla only): "N texts have no Bangla", page-wide, with a
 *    "Translate with AI" fix when AI writing is available (`input.ai`).
 * The first three are warnings named in the publish dialog's summary (`publish`).
 */

/** The fields whose starting text is a placeholder (a button's "Shop now" is a fine text to keep). */
const PLACEHOLDER_FIELDS: Record<string, string> = { heading: 'text', text: 'html', quote: 'text', notice: 'text' }

const normal = (text: string) =>
  text
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

let placeholders: Map<string, Set<string>> | null = null

/** Per type, the starting texts of its placeholder field (registry default, English and Bangla starting texts). */
function placeholderTexts(type: string): Set<string> | undefined {
  if (!placeholders) {
    placeholders = new Map()
    for (const [kind, field] of Object.entries(PLACEHOLDER_FIELDS)) {
      const props = elementMeta(kind)?.props as Obj | undefined
      const texts = [props?.[field], STARTING_PROPS[kind]?.[field], BANGLA_STARTING_TEXTS[kind]?.[field]]
      placeholders.set(kind, new Set(texts.filter((t): t is string => typeof t === 'string').map(normal).filter((t) => t !== '')))
    }
  }
  return placeholders.get(type)
}

let quotes: Set<string> | null = null
const isSampleQuote = (text: string) => (quotes ??= new Set(TEMPLATE_SAMPLE_QUOTES.map(normal))).has(normal(text))

const banglaOf = (element: StyledNode & { translations?: unknown }): Obj => {
  const translations = isObj(element.translations) ? element.translations : {}
  return isObj(translations.bn) ? translations.bn : {}
}

const hideFix = (node_id: string, labelText: string): PageCheckFix => ({ kind: 'apply', label: labelText, node_id, action: { type: 'hide' } })

/** Sample texts, made-up reviews and an ended countdown of one (shown) element. */
export function checkContentElement(element: StyledNode, place: Place, input: PageCheckInput, out: Collector): void {
  const p = isObj(element.props) ? element.props : {}
  const bn = banglaOf(element)

  const field = PLACEHOLDER_FIELDS[element.type]
  const samples = field ? placeholderTexts(element.type) : undefined
  if (field && samples) {
    const found = [str(p[field]), str(bn[field])].find((text) => text !== '' && samples.has(normal(text)))
    if (found) {
      out.add(
        {
          code: 'sample_text',
          severity: 'warning',
          message: ct('issue.sampleText', { name: label(element.type), text: found.replace(/<[^>]*>/g, '').trim() }),
          node_id: element.id,
          field,
          fix: focus(ct('fix.edit'), element.id, field),
          more: [hideFix(element.id, ct('fix.hide'))],
          publish: true,
        },
        place,
      )
    }
  }

  if (element.type === 'testimonials') {
    const config = isObj(p.config) ? p.config : {}
    const items = [...list(config.items), ...list(p.items)]
    const translated = Object.entries(bn).filter(([key]) => key.endsWith('quote')).map(([, text]) => str(text))
    if ([...items.map((item) => str(item.quote)), ...translated].some((text) => text !== '' && isSampleQuote(text))) {
      out.add(
        {
          code: 'sample_reviews',
          severity: 'warning',
          message: ct('issue.sampleReviews', { name: label(element.type) }),
          node_id: element.id,
          field: null,
          fix: focus(ct('fix.edit'), element.id, null),
          more: [{ kind: 'apply', label: ct('fix.delete'), node_id: element.id, action: { type: 'delete' } }],
          publish: true,
        },
        place,
      )
    }
  }

  if (element.type === 'countdown') {
    const now = input.now ?? Date.now()
    const data = input.data?.[element.id] as { state?: string; ends_at?: string | null } | undefined
    const promotion = p.source === 'promotion'
    const end = promotion ? str(data?.ends_at) : str(p.ends_at)
    const time = end ? Date.parse(end) : NaN
    const ended = (promotion && data?.state === 'expired') || (!Number.isNaN(time) && time <= now)
    if (ended) {
      const section = place.chain[place.chain.length - 1]
      out.add(
        {
          code: 'countdown_ended',
          severity: 'warning',
          message: ct(promotion ? 'issue.countdownPromotionEnded' : 'issue.countdownEnded'),
          node_id: element.id,
          field: promotion ? 'promotion_id' : 'ends_at',
          fix: focus(ct('fix.edit'), element.id, promotion ? 'promotion_id' : 'ends_at'),
          more: section ? [hideFix(section.id, ct('fix.hideSection'))] : undefined,
          publish: true,
        },
        place,
      )
    }
  }
}

/** How many shown texts of the page (global sections aside: they are translated in the global) have no Bangla. */
export function countUntranslated(content: BuilderContent): number {
  let count = 0
  for (const raw of content.sections as unknown as Obj[]) {
    if (raw.type !== 'section' || raw.hidden === true || isObj(raw.global)) continue
    count += untranslatedEntries(raw as unknown as BuilderNode).length
  }
  return count
}

/** B24b: "N texts have no Bangla" (only for a store with Bangla); a warning when Bangla is the store's main language. */
export function checkBangla(input: PageCheckInput, out: Collector): void {
  if (!input.bangla) return
  const count = countUntranslated(input.content)
  if (count === 0) return
  out.add(
    {
      code: 'bangla_missing',
      severity: input.bangla === 'main' ? 'warning' : 'tip',
      message: ctFor(documentContext(input.document.key ?? '') === 'app', 'issue.banglaMissing', { count: String(count) }),
      node_id: null,
      field: null,
      fix: input.ai ? { kind: 'translate-page', label: ct('fix.translateAi') } : null,
      details: { count },
    },
    null,
  )
}
