import type { CSSProperties } from 'react'
import { BanknoteIcon, CreditCardIcon, LandmarkIcon, SmartphoneIcon, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { CheckoutOptionStyle, CheckoutSectionStyle } from '../builder/templates/types'
import { isManualMethod } from '../payments/manual-methods'

/*
 * How the checkout's delivery and payment choices and the boxes around its parts look. Chosen in
 * the store builder's checkout design; the standard page uses STANDARD_CHECKOUT_LOOK. Looks only:
 * the radios, their values and their order are the checkout's.
 */

export type CheckoutLook = {
  delivery: CheckoutOptionStyle
  payment: CheckoutOptionStyle
  sections: CheckoutSectionStyle
  icons: boolean
  /** Sets the accent colour of the delivery and payment choices (undefined = the theme's). */
  accent: CSSProperties | undefined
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

const CHECKOUT_BOXES: Record<CheckoutSectionStyle, string> = {
  filled: 'rounded-sf-card border bg-sf-surface p-5 md:p-6',
  outlined: 'rounded-sf-card border-2 border-sf-border bg-sf-surface p-5 md:p-6',
  plain: 'border-b border-sf-border pb-6',
}

/** The classes of the box around a part of the checkout. */
export const checkoutBoxClass = (style: CheckoutSectionStyle): string => cn('flex flex-col', CHECKOUT_BOXES[style])

/** The icon of a payment method. */
export function paymentIcon(code: string): LucideIcon {
  if (code === 'cod') return BanknoteIcon
  if (code === 'bank_transfer') return LandmarkIcon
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
