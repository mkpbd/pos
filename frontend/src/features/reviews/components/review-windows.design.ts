import { fields, needed, windowButtons, windowHead, windowPart, type PageParts } from '@/features/app-designs/parts'

/**
 * U5b: rejecting a review (./reject-review-dialog.tsx). The text below the title names the customer
 * and the product, so a design has no words for it. The reason is optional, as on the server.
 */
export const rejectReviewWindowParts: PageParts = {
  header: windowHead('words', 'live'),
  form: windowPart('appDesigns.part.windowForm', fields({ reason: 'reviews.rejectDialog.reason' }), { required: true }),
  footer: windowButtons({ cancel: 'appDesigns.field.cancel', submit: needed('appDesigns.field.submit', { words: false }) }),
}
