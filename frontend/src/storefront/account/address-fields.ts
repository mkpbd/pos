import { useStorefront } from '../api'
import type { CheckoutAreaMode, CheckoutDivisionMode, CheckoutPostcodeMode, StorefrontBootstrap } from '../types'

/** TH1: the store's address fields (Online store → Settings → Checkout). */
export type StoreAddressFields = { division: CheckoutDivisionMode; postcode: CheckoutPostcodeMode; area: CheckoutAreaMode }

/**
 * The address fields every storefront address form follows. A server that does not send them
 * yet keeps the old form: division first, area typed.
 */
export function addressFieldsOf(checkout: StorefrontBootstrap['checkout'] | undefined): StoreAddressFields {
  return { division: checkout?.division ?? 'required', postcode: checkout?.postcode ?? 'optional', area: checkout?.area ?? 'text' }
}

export function useStoreAddressFields(): StoreAddressFields {
  return addressFieldsOf(useStorefront().checkout)
}
