/*
 * U3: which elements have a pressed and a disabled look (`style.<device>.effects.pressed` /
 * `.disabled`): a button, and the elements that draw buttons and fields. Everything else has
 * neither (nothing in it can be pressed or switched off).
 *
 * `self`: the element is the button (a link, so it is never disabled); `inside`: its buttons and
 * fields are in it.
 */

const CONTROL_ELEMENTS: ReadonlySet<string> = new Set([
  'form', 'contact_form', 'newsletter', 'newsletter_form', 'order_form', 'search_box', 'product_buy', 'cart_body', 'checkout_body',
  'checkout_contact', 'checkout_address', 'checkout_delivery', 'checkout_payment', 'checkout_extra', 'checkout_notes', 'checkout_field', 'checkout_submit',
  'app_part',
])

export type ControlStates = 'self' | 'inside'

export function controlStates(type: unknown): ControlStates | null {
  if (type === 'button') return 'self'
  return typeof type === 'string' && CONTROL_ELEMENTS.has(type) ? 'inside' : null
}

/** The selector of what is pressed (a tag or class more specific than the hover rule, so pressed wins over hover on every device). */
export function pressedSelector(selector: string, states: ControlStates): string {
  return states === 'self' ? `${selector}:is(a,button):active` : `${selector} :is(button,a.sf-button,[role="button"],[data-slot="button"]):active:not([disabled])`
}

/**
 * The selector of what is disabled: by its own attribute, not `:disabled` — the checkout's preview
 * in the editor sits in a disabled fieldset, where every field would look switched off.
 */
export const disabledSelector = (selector: string): string => `${selector} :is(a,button,input,select,textarea,[role="button"],[role="combobox"]):is([disabled],[aria-disabled="true"])`
