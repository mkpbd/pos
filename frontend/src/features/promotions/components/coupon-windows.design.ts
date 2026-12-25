import { fields, needed, windowButtons, windowHead, windowPart, type PageParts } from '@/features/app-designs/parts'

/**
 * U5b: the usage limit of one coupon code (./coupons-panel.tsx). The title names the code and the text
 * says how often it was used, so a design has no words for them. The one input is what the window is
 * for: it stays, though the server takes a change without it.
 */
export const couponLimitWindowParts: PageParts = {
  header: windowHead('live', 'live'),
  form: windowPart('appDesigns.part.windowForm', fields({ usage_limit: needed('promotions.coupons.usesAllowed') }), { required: true }),
  footer: windowButtons({ cancel: 'appDesigns.field.cancel', submit: needed('appDesigns.field.submit', { words: false }) }),
}
