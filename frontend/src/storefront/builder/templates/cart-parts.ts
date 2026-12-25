import type { CheckoutPartBox } from './checkout-parts'

/*
 * CP1: the cart page's own parts — each block of the standard cart page as an element of its own
 * (only in `template:cart`), instead of the whole of it in one piece (`cart_body`), so a design
 * can move, style, reword and leave out each of them. One place for their shapes; the server
 * (ElementRegistry::CART) defines the same.
 */

export const CART_PART_TYPES = ['cart_items', 'cart_progress', 'cart_coupon', 'cart_totals', 'cart_checkout'] as const
export type CartPartType = (typeof CART_PART_TYPES)[number]

/** The products (with the cart's empty and loading states) and the way on to the checkout: a cart made of parts needs both. */
export const CART_REQUIRED_PARTS = ['cart_items', 'cart_checkout'] as const satisfies readonly CartPartType[]

export function isCartPartType(type: unknown): type is CartPartType {
  return (CART_PART_TYPES as readonly unknown[]).includes(type)
}

/** empty_text ✱ ≤ 120, empty_button ✱ ≤ 40 ('' = the standard words): what an empty cart says. */
export type CartItemsProps = { show_count: boolean; empty_text: string; empty_button: string; show_recent: boolean }
export type CartBoxProps = { box: CheckoutPartBox }
/** title ✱ ≤ 80 ('' = the standard heading). */
export type CartTotalsProps = CartBoxProps & { title: string; show_title: boolean }
/** label, continue_label ✱ ≤ 60 ('' = the standard words). */
export type CartCheckoutProps = CartBoxProps & { label: string; show_continue: boolean; continue_label: string }

export const CART_PART_BOXES = ['filled', 'outlined', 'plain', 'none'] as const satisfies readonly CheckoutPartBox[]

/** The translatable texts of each part with their longest length. */
export const CART_PART_TEXT_LIMITS: Record<CartPartType, Record<string, number>> = {
  cart_items: { empty_text: 120, empty_button: 40 },
  cart_progress: {},
  cart_coupon: {},
  cart_totals: { title: 80 },
  cart_checkout: { label: 60, continue_label: 60 },
}

/** Each part as a new design has it (the server's defaults). */
export const CART_PART_DEFAULTS: Record<CartPartType, Record<string, unknown>> = {
  cart_items: { show_count: true, empty_text: '', empty_button: '', show_recent: true },
  cart_progress: { box: 'none' },
  cart_coupon: { box: 'filled' },
  cart_totals: { title: '', show_title: true, box: 'filled' },
  cart_checkout: { label: '', show_continue: true, continue_label: '', box: 'none' },
}
