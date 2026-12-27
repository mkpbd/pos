import { card, header, inPlace, needed, part, row, tabs, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/**
 * /marketing/tracking: one form over its cards, and nowhere else can these be set, so each card stays.
 * An input that is left out keeps what is saved, and shows when it has an error.
 */
export const trackingParts: PageParts = {
  header: header(),
  tabs: tabs(),
  note: part('appDesigns.part.note', { text: inPlace('appDesigns.field.description') }),
  // It also says that the settings load, or that they could not.
  meta: card('marketing.tracking.meta.title', {
    meta_pixel_id: { label: 'marketing.tracking.pixelId', help: true },
    meta_capi_enabled: { label: 'marketing.tracking.capi', help: true },
    meta_capi_token: { label: 'marketing.tracking.token', help: true },
    meta_test_event_code: { label: 'marketing.tracking.testCode', help: true },
    send_test: 'marketing.tracking.sendTest',
    last_event: wordless('appDesigns.marketing.lastEvent'),
  }, { required: true }),
  ga4: card('appDesigns.marketing.ga4', {
    ga4_measurement_id: needed('marketing.tracking.ga4.id', { fixed: true, help: true }),
  }, { required: true, gap: 0 }),
  tiktok: card('marketing.tracking.tiktok.title', {
    tiktok_pixel_id: needed('marketing.tracking.tiktok.id', { fixed: true, help: true }),
  }, { required: true, gap: 0 }),
  // Its warning, and the note of who may change the code, always show.
  code: card('marketing.tracking.code.title', {
    head_code: { label: 'marketing.tracking.code.head', fixed: true },
    body_code: { label: 'marketing.tracking.code.body', fixed: true, help: true },
  }, { required: true }),
  actions: part('appDesigns.part.windowButtons', {
    discard: needed('marketing.discard'),
    save: needed('marketing.tracking.save'),
  }, { required: true, gap: 0 }),
}

export const trackingLayout: PageLayout = { rows: [row('laptop', [50, 'ga4'], [50, 'tiktok'])] }
