import { elementMeta } from '@/storefront/builder/registry'
import { IMAGE_MEDIA_ID } from '@/storefront/builder/test-payload'
import type { BuilderContent } from '@/storefront/builder/types'

/*
 * B22c (tests): a big generated page — 60 sections of 2–4 columns, about 500 elements of mixed
 * types (heading, text, image, button, accordion, nested inner rows, a product grid and a hero
 * slider every tenth section) with computer, tablet and phone styles. Deterministic: the same
 * document every call, so render counts and timings compare between runs.
 */

export const BIG_SECTIONS = 60

type Json = Record<string, unknown>

const common = { visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} }

/** Per-device styles: a base, a tablet and a phone override. */
function deviceStyle(n: number): Json {
  return {
    base: { spacing: { padding: { top: `${8 + (n % 5) * 4}px`, bottom: '8px' } }, typography: { size: `${16 + (n % 4) * 2}px`, align: 'left' } },
    tablet: { spacing: { padding: { top: '6px' } }, typography: { size: '16px' } },
    mobile: { spacing: { padding: { top: '4px' } }, typography: { size: '14px', align: 'center' } },
  }
}

function element(id: string, type: string, props: Json, n: number): Json {
  return { id, type, props, style: deviceStyle(n), ...common }
}

function leaf(id: string, n: number): Json {
  switch (n % 6) {
    case 0:
      return element(id, 'heading', { text: `Heading number ${n}`, level: 2 + (n % 3), link: null }, n)
    case 1:
      return element(id, 'text', { html: `<p>Paragraph ${n}: small batches, local farms and <strong>no shortcuts</strong>.</p>` }, n)
    case 2:
      return element(id, 'image', { media_id: IMAGE_MEDIA_ID, alt: `Picture ${n}`, link: null, aspect: '4:3', fit: 'cover' }, n)
    case 3:
      return element(id, 'button', { label: `Button ${n}`, link: { url: '/shop' }, variant: 'primary', size: 'md', full_width: false }, n)
    case 4:
      return element(id, 'accordion', { ...(structuredClone(elementMeta('accordion')!.props) as Json) }, n)
    default:
      return element(id, 'heading', { text: `Subheading ${n}`, level: 3, link: null }, n)
  }
}

function width(count: number): Json {
  const base = Math.round((100 / count) * 100) / 100
  return { base, tablet: count > 2 ? 50 : base, mobile: 100 }
}

/** The big document (a fresh copy each call); B23a: `count` sections makes a longer one (150 ≈ 2 000 Layers rows). */
export function bigDocument(count = BIG_SECTIONS): BuilderContent {
  let n = 0
  const sections: Json[] = []
  for (let s = 0; s < count; s += 1) {
    const columnCount = 2 + (s % 3)
    const columns: Json[] = []
    for (let c = 0; c < columnCount; c += 1) {
      const elements: Json[] = []
      if (s % 10 === 0 && c === 0) {
        // A wrapped element (data from the server) every tenth section.
        elements.push(
          s % 20 === 0
            ? element(`e${s}_${c}_w`, 'hero_slider', { title: null, subtitle: null, config: { autoplay_seconds: 6, height: 'large' }, items: [] }, n++)
            : element(`e${s}_${c}_w`, 'product_grid', { title: `Best sellers ${s}`, subtitle: null, config: { source: 'best_sellers', category_id: null, limit: 8, columns: 4, view_all_url: null }, items: [] }, n++),
        )
      }
      const count = 2 + ((s + c) % 3 === 0 ? 1 : 0)
      for (let e = 0; e < count; e += 1) elements.push(leaf(`e${s}_${c}_${e}`, n++))
      if ((s + c) % 8 === 0) {
        // A nested inner row with two columns.
        const inner: Json[] = [0, 1].map((k) => ({
          id: `c${s}_${c}_r${k}`,
          type: 'column',
          width: { base: 50, tablet: 50, mobile: 100 },
          style: {},
          elements: [leaf(`e${s}_${c}_r${k}a`, n++), leaf(`e${s}_${c}_r${k}b`, n++)],
        }))
        elements.push({ id: `e${s}_${c}_row`, type: 'inner_row', props: {}, style: { base: { layout: { gap: '16px' } }, mobile: { layout: { gap: '8px' } } }, ...common, columns: inner })
      }
      columns.push({ id: `c${s}_${c}`, type: 'column', width: width(columnCount), style: {}, elements })
    }
    sections.push({
      id: `s${s}`,
      type: 'section',
      props: { layout: 'boxed', anchor: null },
      style: {
        base: { spacing: { padding: { top: '48px', right: '0px', bottom: '48px', left: '0px' } }, layout: { gap: '24px', align: 'center' } },
        tablet: { spacing: { padding: { top: '32px', bottom: '32px' } } },
        mobile: { spacing: { padding: { top: '24px', bottom: '24px' } }, layout: { gap: '12px' } },
      },
      ...common,
      columns,
    })
  }
  return { schema_version: 1, sections } as unknown as BuilderContent
}

/** Element count of a document (inner rows count, columns and sections don't). */
export function countElements(content: BuilderContent): number {
  let count = 0
  const visit = (elements: readonly Json[]) => {
    for (const el of elements) {
      count += 1
      for (const column of (el.columns as Json[] | undefined) ?? []) visit(column.elements as Json[])
    }
  }
  for (const section of content.sections as unknown as Json[]) for (const column of section.columns as Json[]) visit(column.elements as Json[])
  return count
}
