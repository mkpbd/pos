import type { CheckoutPartBox } from './checkout-parts'

/*
 * OP1: the order page's own parts — each block of the standard "thank you" / order page as an
 * element of its own (only in `template:order`), instead of the whole of it in one piece
 * (`order_summary`), so a design can move, style, reword and leave out each of them. One place for
 * their shapes; the server (ElementRegistry::ORDER) defines the same.
 */

export const ORDER_PART_TYPES = ['order_heading', 'order_payment', 'order_items', 'order_totals', 'order_address', 'order_delivery', 'order_timeline'] as const
export type OrderPartType = (typeof ORDER_PART_TYPES)[number]

/** Without it a shopper who still has to pay could not; a design made of parts needs it (it draws nothing for the other orders). */
export const ORDER_REQUIRED_PARTS = ['order_payment'] as const satisfies readonly OrderPartType[]

export function isOrderPartType(type: unknown): type is OrderPartType {
  return (ORDER_PART_TYPES as readonly unknown[]).includes(type)
}

/** What each part shows, in its starting order. */
export const ORDER_PART_FIELDS = {
  order_heading: ['placed', 'title', 'text', 'status', 'date', 'call', 'account'],
  order_payment: ['pay'],
  order_items: ['items'],
  order_totals: ['totals'],
  order_address: ['name', 'address_line', 'area', 'division', 'phone'],
  order_delivery: ['method', 'courier', 'payment', 'contact'],
  order_timeline: ['steps'],
} as const satisfies Record<OrderPartType, readonly string[]>
export type OrderFieldId = (typeof ORDER_PART_FIELDS)[OrderPartType][number]

/** All their part is for: never left out of it (the part can be deleted). */
export const ORDER_FIXED_FIELDS: readonly string[] = ['pay', 'items', 'totals', 'steps'] satisfies readonly OrderFieldId[]
/** The entries without words of their own: the order's own status, and the fixed ones. */
export const ORDER_WORDLESS_FIELDS: readonly string[] = ['status', ...ORDER_FIXED_FIELDS]
/** The most lines of text of its own one part holds. */
export const ORDER_LINES_MAX = 10

/** One entry of a part's list: a standard one (`id` in ORDER_PART_FIELDS; label ✱ ≤ 300, '' = the standard words) or a line of the store's own (label ✱ 1–300). */
export type OrderPartField = { id: string; label: string; hidden: boolean }

export type OrderAlign = 'left' | 'center'
type Fields = { fields: OrderPartField[] }
/** title: ✱ ≤ 80 ('' = the standard heading). */
type Heading = { title: string; show_title: boolean; box: CheckoutPartBox }
export type OrderHeadingProps = Fields & {
  align: OrderAlign
  box: CheckoutPartBox
  /** ✱ ≤ 120: the heading when the shopper opens the order again later ('' = "Order WEB-000010"). */
  later_title: string
}
export type OrderCardProps = Fields & Heading
export type OrderItemsProps = OrderCardProps & { show_image: boolean; show_variant: boolean; show_sku: boolean; show_quantity: boolean }
/** ✱ ≤ 40 each ('' = the standard words). */
export type OrderTotalsProps = OrderCardProps & { subtotal_label: string; tax_label: string; delivery_label: string; total_label: string }
/** pickup_title: ✱ ≤ 80, the heading for an order the shopper collects. */
export type OrderAddressProps = OrderCardProps & { pickup_title: string }
export type OrderTimelineProps = OrderCardProps & { show_dates: boolean; newest_first: boolean; accent_color: string | null }

export const ORDER_PART_ENUMS = { box: ['filled', 'outlined', 'plain', 'none'], align: ['left', 'center'] } as const satisfies { box: readonly CheckoutPartBox[]; align: readonly OrderAlign[] }

/** Text limits (✱ translatable). */
export const ORDER_PART_TEXT = { title: 80, later_title: 120, total_label: 40, field: 300 } as const

/** The translatable texts of each part with their longest length (the registry's patterns). */
export const ORDER_PART_TEXT_LIMITS: Record<OrderPartType, Record<string, number>> = (() => {
  const { title, later_title, total_label, field } = ORDER_PART_TEXT
  const card = { title, 'fields.*.label': field }
  return {
    order_heading: { later_title, 'fields.*.label': field },
    order_payment: card,
    order_items: card,
    order_totals: { title, subtotal_label: total_label, tax_label: total_label, delivery_label: total_label, total_label, 'fields.*.label': field },
    order_address: { title, pickup_title: title, 'fields.*.label': field },
    order_delivery: card,
    order_timeline: card,
  }
})()

export const isStandardOrderField = (type: OrderPartType, id: string): id is OrderFieldId => (ORDER_PART_FIELDS[type] as readonly string[]).includes(id)

/** A part's list as a new design has it. */
export const standardOrderFields = (type: OrderPartType): OrderPartField[] => ORDER_PART_FIELDS[type].map((id) => ({ id, label: '', hidden: false }))

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** A part's list, whatever the payload holds: every standard entry once and the store's own lines, in the design's order. */
export function readOrderFields(type: OrderPartType, value: unknown): OrderPartField[] {
  const out: OrderPartField[] = []
  for (const item of Array.isArray(value) ? value : []) {
    if (!isObject(item) || typeof item.id !== 'string' || out.some((field) => field.id === item.id)) continue
    const label = typeof item.label === 'string' ? item.label.slice(0, ORDER_PART_TEXT.field) : ''
    const standard = isStandardOrderField(type, item.id)
    if (!standard && label.trim() === '') continue
    out.push({ id: item.id, label, hidden: standard && item.hidden === true && !ORDER_FIXED_FIELDS.includes(item.id) })
  }
  return [...out, ...standardOrderFields(type).filter((field) => !out.some((given) => given.id === field.id))]
}
