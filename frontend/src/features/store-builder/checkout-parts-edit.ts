import { elementMeta } from '@/storefront/builder/registry'
import type { CheckoutPartType } from '@/storefront/builder/templates/checkout-parts'
import type { BuilderContent, Column, Element, InnerRowElement, Section, Style } from '@/storefront/builder/types'
import { collectIds, findNode, newColumn, newId, setNode } from './tree'

/*
 * CB1 (pure): "Edit each part separately" — the checkout design's one checkout form taken apart
 * into its own parts (contact, address, delivery, payment … the order button), side by side as
 * they were and looking the same, so each can be moved, sized and styled by itself.
 */

/** The parts beside the summary, in the standard page's order. */
const MAIN_PARTS: readonly CheckoutPartType[] = ['checkout_contact', 'checkout_address', 'checkout_delivery', 'checkout_payment', 'checkout_extra', 'checkout_notes', 'checkout_submit']

const RADII: Record<string, string> = { none: '0px', small: '6px', large: '24px' }

/** The boxes' own corners, shadow and colour (CF3) as the parts' style. */
function boxStyle(props: Record<string, unknown>): Style | null {
  if (props.section_style === 'plain') return null
  const radius = RADII[String(props.card_radius)]
  const style: Style = {
    ...(radius && { border: { radius: { tl: radius, tr: radius, br: radius, bl: radius } } }),
    ...(props.card_shadow === true && { effects: { shadow: [{ x: 0, y: 4, blur: 6, spread: -1, color: '#0000001a', inset: false }] } }),
    ...(typeof props.card_color === 'string' && { background: { type: 'color' as const, color: props.card_color } }),
  }
  return Object.keys(style).length > 0 ? style : null
}

const isEmpty = (value: unknown) => typeof value !== 'object' || value === null || Object.keys(value).length === 0

/** Shown to everyone, always, everywhere (a checkout can only be published so): nothing is lost with the element itself. */
const isPlain = (element: Element) => isEmpty(element.style) && !element.hidden && !element.schedule && Object.values(element.visibility ?? {}).every(Boolean)

/**
 * The whole checkout form `id` replaced by its parts; `id` of the result: the first part (null:
 * nothing changed). Its section gets the two columns when the form is all it holds, else a row
 * takes the form's place; inside a row already, the parts go one under another.
 */
export function splitCheckoutBody(content: BuilderContent, id: string): { content: BuilderContent; id: string | null } {
  const info = findNode(content, id)
  if (info?.kind !== 'element' || info.node.type !== 'checkout_body' || !info.parentId) return { content, id: null }
  const parent = findNode(content, info.parentId)
  const section = findNode(content, info.sectionId)
  if (parent?.kind !== 'column' || section?.kind !== 'section') return { content, id: null }
  const body = info.node as Element
  const column = parent.node as Column
  const p = body.props as Record<string, unknown>
  const taken = collectIds(content)
  const box = p.section_style ?? 'filled'
  const heading = { box, show_number: p.show_steps ?? true }
  const inputs = { input_style: p.input_style ?? 'outlined', label_style: p.label_style ?? 'above' }
  const options = { ...heading, show_icons: p.show_icons ?? false, accent_color: p.accent_color ?? null }
  const own: Record<Exclude<CheckoutPartType, 'checkout_field'>, Record<string, unknown>> = {
    checkout_contact: { ...heading, ...inputs },
    checkout_address: { ...heading, ...inputs },
    checkout_delivery: { ...options, option_style: p.delivery_style ?? 'cards' },
    checkout_payment: { ...options, option_style: p.payment_style ?? 'cards' },
    checkout_extra: { ...heading, ...inputs },
    checkout_notes: { ...heading, ...inputs, open: p.notes_open ?? false },
    checkout_summary: { box, sticky: p.sticky_summary ?? true, show_coupon: p.show_coupon ?? true, show_edit_cart: p.show_edit_cart ?? true },
    checkout_submit: { box, show_trust: p.show_trust ?? true, trust_text: p.trust_text ?? '', mobile_bar: p.mobile_bar ?? true },
  }
  const style = boxStyle(p)
  const trust = (body.translations as { bn?: Record<string, string> } | undefined)?.bn?.trust_text
  const part = (type: CheckoutPartType): Element =>
    ({
      id: newId('e', taken),
      type,
      props: { ...structuredClone(elementMeta(type)!.props), ...own[type as keyof typeof own] },
      style: style ? { base: structuredClone(style) } : {},
      visibility: { desktop: true, tablet: true, mobile: true },
      hidden: false,
      schedule: null,
      translations: type === 'checkout_submit' && trust ? { bn: { trust_text: trust } } : {},
    }) as unknown as Element
  const main = MAIN_PARTS.map(part)
  const summary = part('checkout_summary')
  const first = main[0]!.id
  const replaced = (elements: Element[]) => setNode(content, { ...column, elements: column.elements.flatMap((element) => (element.id === id ? elements : [element])) })

  // Rows don't nest: the parts one under another, the summary first or last as it was on phones.
  if (parent.inner) return { content: replaced([summary, ...main]), id: first }

  const left = newColumn({ base: 66, tablet: 60, mobile: 100 }, taken, main)
  const right = newColumn({ base: 34, tablet: 40, mobile: 100 }, taken, [summary])
  const columns = p.summary_position === 'left' ? [right, left] : [left, right]
  const whole = section.node as Section
  if (whole.columns.length === 1 && column.elements.length === 1 && isPlain(body) && isEmpty(column.style)) {
    return { content: setNode(content, { ...whole, columns }), id: first }
  }
  const row = {
    id: newId('e', taken),
    type: 'inner_row',
    props: {},
    style: body.style ?? {},
    visibility: body.visibility,
    hidden: body.hidden,
    schedule: body.schedule ?? null,
    translations: {},
    columns: columns as InnerRowElement['columns'],
  } as InnerRowElement
  return { content: replaced([row as unknown as Element]), id: first }
}
