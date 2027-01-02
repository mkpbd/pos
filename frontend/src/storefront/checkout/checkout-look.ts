import type { CSSProperties } from 'react'
import { BanknoteIcon, CreditCardIcon, LandmarkIcon, NotebookPenIcon, SmartphoneIcon, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { CheckoutPartBox } from '../builder/templates/checkout-parts'
import type { CheckoutCardRadius, CheckoutInputStyle, CheckoutLabelStyle, CheckoutOptionStyle } from '../builder/templates/types'
import type { MessageKey } from '../i18n/en'
import { isManualMethod } from '../payments/manual-methods'

/*
 * How the checkout's delivery and payment choices and the boxes around its parts look. Chosen in
 * the store builder's checkout design; the standard page uses STANDARD_CHECKOUT_LOOK. Looks only:
 * the radios, their values and their order are the checkout's.
 */

export type CheckoutLook = {
  delivery: CheckoutOptionStyle
  payment: CheckoutOptionStyle
  /** CB1: `none` = no box at all (a part placed on its own draws its box itself). */
  sections: CheckoutPartBox
  icons: boolean
  /** Sets the accent colour of the delivery and payment choices (undefined = the theme's). */
  accent: CSSProperties | undefined
  /** CF3: the boxes' corners (absent = the theme's card corners). */
  radius?: CheckoutCardRadius
  /** CF3: a shadow under the boxes. */
  shadow?: boolean
  /** CF3: the boxes' colour as CSS (absent = the theme's surface). */
  cardColor?: string
  /** CF3: the input boxes (absent = outlined). */
  inputs?: CheckoutInputStyle
  /** CF3: where the field names go (absent = above the box). */
  labels?: CheckoutLabelStyle
}

export const STANDARD_CHECKOUT_LOOK: CheckoutLook = { delivery: 'cards', payment: 'cards', sections: 'filled', icons: false, accent: undefined }

const OPTION_GROUPS: Record<CheckoutOptionStyle, string> = {
  cards: 'flex flex-col gap-3',
  // As many columns as fit: side by side on wide screens, one under another on phones.
  grid: 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-3',
  list: 'flex flex-col divide-y divide-sf-border overflow-hidden rounded-lg border-2 border-sf-border',
}

/** The classes around a group of choices. */
export const optionGroupClass = (style: CheckoutOptionStyle): string => OPTION_GROUPS[style]

/** The classes of one choice (a label around its radio). */
export const optionClass = (style: CheckoutOptionStyle): string =>
  cn(
    'flex cursor-pointer items-start gap-3 p-4 transition has-focus-visible:outline-2 has-focus-visible:outline-sf-accent',
    style === 'list'
      ? 'has-checked:bg-sf-accent/10 has-focus-visible:-outline-offset-2'
      : 'rounded-lg border-2 border-sf-border has-checked:border-sf-accent has-checked:bg-sf-accent/5',
  )

const CHECKOUT_BOXES: Record<CheckoutPartBox, string> = {
  filled: 'border p-5 md:p-6',
  outlined: 'border-2 border-sf-border p-5 md:p-6',
  plain: 'border-b border-sf-border pb-6',
  none: '',
}

const CARD_RADII: Record<CheckoutCardRadius, string> = { theme: 'rounded-sf-card', none: 'rounded-none', small: 'rounded-md', large: 'rounded-3xl' }

/**
 * The classes of the box around a part of the checkout. CF3: a box's corners, shadow and colour
 * (none of them for "no box, only a line"); the colour comes from the page's `--checkout-card`.
 */
export const checkoutBoxClass = (look: Pick<CheckoutLook, 'sections' | 'radius' | 'shadow' | 'cardColor'>): string => {
  const boxed = look.sections !== 'plain' && look.sections !== 'none'
  return cn('flex flex-col', CHECKOUT_BOXES[look.sections], boxed && CARD_RADII[look.radius ?? 'theme'], boxed && look.shadow && 'shadow-md', boxed && (look.cardColor ? 'bg-(--checkout-card)' : 'bg-sf-surface'))
}

/* CF3: the input boxes, by the `sf-input` mark every checkout input carries (the invalid frame stays). */
const INPUT_STYLES: Record<CheckoutInputStyle, string> = {
  outlined: '',
  filled: '[&_.sf-input]:border-transparent [&_.sf-input]:bg-sf-canvas [&_.sf-input[aria-invalid=true]]:border-sf-sale',
  underline:
    '[&_.sf-input]:rounded-none [&_.sf-input]:border-0 [&_.sf-input]:border-b-2 [&_.sf-input]:bg-transparent [&_.sf-input]:px-1 [&_.sf-input[aria-invalid=true]]:border-sf-sale',
}

/** CF3: the classes of the checkout's outer element (the input boxes). */
export const checkoutRootClass = (look: CheckoutLook): string => INPUT_STYLES[look.inputs ?? 'outlined']

/** CF3: the style of the checkout's outer element (the boxes' own colour). */
export const checkoutRootStyle = (look: CheckoutLook): CSSProperties | undefined => (look.cardColor ? ({ '--checkout-card': look.cardColor } as CSSProperties) : undefined)

/** What the standard payment methods say under their names. */
export const PAYMENT_DESCRIPTIONS: Record<string, MessageKey> = {
  cod: 'checkout.payment.cod',
  bank_transfer: 'checkout.payment.bankTransfer',
  on_account: 'checkout.payment.onAccount',
}

/** The icon of a payment method. */
export function paymentIcon(code: string): LucideIcon {
  if (code === 'cod') return BanknoteIcon
  if (code === 'bank_transfer') return LandmarkIcon
  if (code === 'on_account') return NotebookPenIcon
  return isManualMethod(code) ? SmartphoneIcon : CreditCardIcon
}

/**
 * CX2: which helpers the checkout shows around the form — numbered steps, the coupon field and
 * "Edit cart" in the summary, the line under the order button (its own words or the standard
 * ones), the note open from the start and the order bar at the bottom on phones. Chosen in the
 * store builder's checkout design; the standard page uses STANDARD_CHECKOUT_PARTS.
 */
export type CheckoutParts = {
  steps: boolean
  coupon: boolean
  editCart: boolean
  trust: boolean
  /** '' = the standard words. */
  trustText: string
  notesOpen: boolean
  mobileBar: boolean
}

export const STANDARD_CHECKOUT_PARTS: CheckoutParts = { steps: true, coupon: true, editCart: true, trust: true, trustText: '', notesOpen: false, mobileBar: true }
