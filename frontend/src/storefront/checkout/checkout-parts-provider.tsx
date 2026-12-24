import { useMemo, useRef, type ReactNode } from 'react'
import type { CheckoutDesign } from '../builder/templates/checkout-parts'
import { CheckoutLabelsContext, CheckoutPageContext } from './checkout-context'
import { MobilePlaceBar } from './checkout-sections'
import { useCheckoutForm, type CheckoutReady } from './use-checkout-form'

/**
 * CB1: the one checkout form around a design made of parts. Every part (./checkout-parts) draws
 * its piece of it, wherever the design puts it; there is no <form> element, as the page may hold
 * others (the coupon box, a search box) and forms cannot sit inside each other.
 */
export function CheckoutPartsProvider({ design, children, ...ready }: CheckoutReady & { design: CheckoutDesign; children: ReactNode }) {
  const checkout = useCheckoutForm({ ...ready, design })
  const { bindRoot } = checkout
  const submitRef = useRef<HTMLDivElement>(null)
  const labels = useMemo(() => ready.options.field_labels ?? {}, [ready.options.field_labels])
  return (
    <CheckoutPageContext value={{ checkout, design, submitRef }}>
      <CheckoutLabelsContext value={labels}>
        <div ref={bindRoot} data-testid="checkout-page">
          {children}
        </div>
        {design.submit.mobileBar && <MobilePlaceBar target={submitRef} checkout={checkout} label={design.submit.label} />}
      </CheckoutLabelsContext>
    </CheckoutPageContext>
  )
}
