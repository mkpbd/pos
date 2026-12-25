/*
 * CP1 editor model (pure): friendly messages for the problems of the cart page's own parts. The
 * prop rules are the storefront's (`cartPartPropProblems` in prop-problems.ts).
 */

import { translate } from '@/i18n/use-i18n'
import { cartPartPropProblems, type PropProblem } from '@/storefront/builder/prop-problems'
import { CART_PART_TEXT_LIMITS, CART_PART_TYPES, type CartPartType } from '@/storefront/builder/templates/cart-parts'

export const CART_TYPES: ReadonlySet<string> = new Set(CART_PART_TYPES)

function cartPartMessage(type: string, problem: PropProblem): string {
  const max = CART_PART_TEXT_LIMITS[type as CartPartType]?.[problem.path]
  if (problem.code === 'too_long') return max ? translate('builderInspector.v.atMost', { max: String(max) }) : translate('builderInspector.v.tooLong')
  return translate('builderInspector.v.chooseOption')
}

/** Every problem of a cart part: `{path: 'props.<field>', message}`. */
export const cartPartProblems = (type: string, props: unknown): { path: string; message: string }[] =>
  cartPartPropProblems(type, props).map((problem) => ({ path: `props.${problem.path}`, message: cartPartMessage(type, problem) }))
