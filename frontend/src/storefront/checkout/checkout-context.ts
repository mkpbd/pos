import { createContext, useContext, type RefObject } from 'react'
import type { UseFormReturn } from 'react-hook-form'
import type { BoxedField } from '../builder/render-context'
import type { CheckoutDesign, CheckoutPartField } from '../builder/templates/checkout-parts'
import type { SummaryPosition } from '../builder/templates/types'
import { useLocale } from '../i18n/locale'
import type { CheckoutDivisionMode, CheckoutFieldLabels, CheckoutLabelField, CheckoutPostcodeMode, GeoId, GeoThana } from '../types'
import { STANDARD_CHECKOUT_LOOK, STANDARD_CHECKOUT_PARTS, type CheckoutLook, type CheckoutParts } from './checkout-look'
import type { CheckoutValues } from './schema'
import type { CheckoutState } from './use-checkout-form'

/** What the checkout's sections share: the design around them and the shapes they are given. */

export type CheckoutFormApi = UseFormReturn<CheckoutValues>

/**
 * B23c: how the checkout's content is laid out. The standard page draws its own heading; the store
 * builder's checkout template draws its own heading instead, may move or unstick the summary and
 * chooses how the parts and the delivery and payment choices look.
 */
export type CheckoutLayout = { heading: boolean; summary: SummaryPosition; sticky: boolean; look: CheckoutLook; parts: CheckoutParts }

/** The chosen look, read by every section of the form and the summary. */
export const CheckoutLookContext = createContext<CheckoutLook>(STANDARD_CHECKOUT_LOOK)
/** CX2: the chosen helpers, read by the section headings, the note and the summary. */
export const CheckoutPartsContext = createContext<CheckoutParts>(STANDARD_CHECKOUT_PARTS)
/** CF2: the store's own names for the standard fields (Settings → Checkout or the page builder). */
export const CheckoutLabelsContext = createContext<CheckoutFieldLabels>({})

/** CB1: a part's own heading ('' = the standard words) and whether it shows. */
export const CheckoutHeadingContext = createContext<{ title: string; showTitle: boolean }>({ title: '', showTitle: true })
/** CB2: the standard fields of the part around, in the design's order; null = as the standard page has them. */
export const CheckoutFieldsContext = createContext<CheckoutPartField[] | null>(null)
/** CB4: the own inputs to draw between those fields. */
export const CheckoutOwnFieldsContext = createContext<readonly BoxedField[]>([])

/** CB2: a field's example and help — the design's, else the standard ones. */
export const ownTexts = (field: CheckoutPartField | null, standard: { placeholder?: string; help?: string } = {}) => ({
  placeholder: field?.placeholder.trim() || standard.placeholder,
  hint: field?.help.trim() || standard.help,
})

/** CB1: the one checkout form of a design made of parts, for each part to draw and change; null outside such a page. */
export const CheckoutPageContext = createContext<{ checkout: CheckoutState; design: CheckoutDesign; submitRef: RefObject<HTMLDivElement | null> } | null>(null)

/** A field error to show: a client-side message key translated, a server message as it is. */
export function useErrorText() {
  const { translateMessage, digits } = useLocale()
  return (message: string | undefined) => (message ? digits(translateMessage(message)) : undefined)
}

/**
 * CF2: a field's name — the store's (Bangla when the page is in Bangla and it has one, else
 * English) or the standard one. A store-named optional field says so as the standard names do.
 * CB2: the checkout design's name for it (`design`) comes first.
 */
export function useFieldLabel() {
  const { locale, t } = useLocale()
  const labels = useContext(CheckoutLabelsContext)
  return (field: CheckoutLabelField, standard: string, optional = false, design: CheckoutPartField | null = null): string => {
    const own = labels[field]
    const named = design?.label.trim() || (locale === 'bn' ? own?.bn : undefined) || own?.en
    if (!named) return standard
    return optional ? t('checkout.extra.optional', { label: named }) : named
  }
}

export type PhoneCheck = { phone: string | null; confirmed: boolean; onVerified: (phone: string) => void }

export type GeoQuery = { data?: { id: GeoId; name: string; name_bn: string | null }[]; isPending: boolean; isError: boolean }

/** TH1: the store's division and postcode fields, and the district's upazilas and thanas (empty = the area is typed). */
export type AddressFields = { division: CheckoutDivisionMode; postcode: CheckoutPostcodeMode; thanas: GeoThana[] }

/** UX1: whether someone other than the contact person receives the order. */
export type Recipient = { other: boolean; onChange: (other: boolean) => void }
