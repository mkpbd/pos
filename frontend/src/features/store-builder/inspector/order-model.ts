/*
 * OP1 editor model (pure): plain words for the order page's own parts and what they show, and
 * friendly messages for their problems. The prop rules are the storefront's
 * (`orderPartPropProblems` in validate.ts).
 */

import { translate } from '@/i18n/use-i18n'
import { isStandardOrderField, ORDER_PART_TEXT, ORDER_PART_TYPES, type OrderAlign, type OrderFieldId, type OrderPartField, type OrderPartType } from '@/storefront/builder/templates/order-parts'
import { orderPartPropProblems, type PropProblem } from '@/storefront/builder/prop-problems'
import { withLabels } from './b18-motion'

export const ORDER_TYPES: ReadonlySet<string> = new Set(ORDER_PART_TYPES)

export const ORDER_ALIGNS: { value: OrderAlign; label: string }[] = withLabels('builderForms.op.align', 'value', [{ value: 'left' }, { value: 'center' }] as const)

/** An entry's name in the admin's language: what the standard one shows, the words of an own line. */
export const orderEntryName = (type: OrderPartType, field: Pick<OrderPartField, 'id' | 'label'>): string =>
  isStandardOrderField(type, field.id) ? translate(`builderForms.op.field.${field.id as OrderFieldId}`) : field.label.trim() || translate('builderForms.op.line')

/** The entries that hold words with the order's own details in them (`{name}`, `{number}` …): the thank-you heading's, and every own line. */
export const takesDetails = (type: OrderPartType, id: string) => type === 'order_heading' || !isStandardOrderField(type, id)

const T = ORDER_PART_TEXT
const LIMITS: Record<string, number> = { title: T.title, pickup_title: T.title, later_title: T.later_title, subtotal_label: T.total_label, tax_label: T.total_label, delivery_label: T.total_label, total_label: T.total_label, label: T.field }

function orderPartMessage(problem: PropProblem): string {
  const max = LIMITS[problem.path.split('.').pop() ?? '']
  if (problem.code === 'too_long') return max ? translate('builderInspector.v.atMost', { max: String(max) }) : translate('builderInspector.v.tooLong')
  if (problem.code === 'required') return translate('builderForms.op.problem.line')
  return translate('builderInspector.v.chooseOption')
}

/** Every problem of an order part: `{path: 'props.<field>', message}`. */
export const orderPartProblems = (type: string, props: unknown): { path: string; message: string }[] => orderPartPropProblems(type, props).map((problem) => ({ path: `props.${problem.path}`, message: orderPartMessage(problem) }))
