import { card, columns, fields, header, inPlace, needed, part, row, tabs, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

const form: PageParts = {
  offer: part('promotions.editor.offer', {
    required_note: inPlace('common.requiredNote'),
    heading: inPlace('appDesigns.field.heading'),
    intro: inPlace('appDesigns.field.intro'),
    ...fields({
      name: needed('promotions.editor.name'),
      description: { label: 'promotions.editor.description', help: undefined },
      translations: wordless('appDesigns.field.translations', { help: undefined }),
      type: needed('promotions.editor.type'),
      // What these are called, or the text below them, says what was chosen above.
      value: needed('appDesigns.promotions.value', { words: false, help: undefined }),
      scope: needed('promotions.editor.appliesTo', { help: undefined }),
      target_ids: needed('appDesigns.promotions.targets', { words: false, help: undefined }),
      min_subtotal: wordless('appDesigns.promotions.minSubtotal', { help: undefined }),
      max_discount: wordless('appDesigns.promotions.maxDiscount'),
    }),
  }, { required: true }),
  where: part('promotions.editor.where', {
    heading: inPlace('appDesigns.field.heading'),
    channels: needed('promotions.editor.where', { words: false, fixed: true }),
  }, { required: true }),
  how: card('promotions.editor.how', fields({
    trigger: needed('promotions.editor.trigger', { help: undefined }),
    // It also stops an offer that runs.
    is_active: needed('promotions.editor.active', { help: undefined }),
  }), { required: true }),
  schedule: card('promotions.editor.schedule', {
    intro: inPlace('appDesigns.field.intro', { words: false }),
    ...fields({
      starts_at: 'promotions.editor.starts',
      ends_at: 'promotions.editor.ends',
      show_countdown: 'promotions.editor.countdown',
    }),
  }),
  limits: card('promotions.editor.limits', fields({
    usage_limit: 'promotions.editor.totalUses',
    usage_limit_per_customer: 'promotions.editor.perCustomer',
  })),
}

const rows: PageLayout['rows'] = [row('tablet', [70, 'offer'], [30, 'where', 'how', 'schedule', 'limits'])]

/** /promotions/new */
export const newPromotionParts: PageParts = {
  header: header({
    back: 'promotions.all',
    save: needed('promotions.create'),
  }),
  note: part('appDesigns.part.note'),
  ...form,
}
export const newPromotionLayout: PageLayout = { rows }

/** /promotions/:promotionId */
export const promotionParts: PageParts = {
  header: header({
    status: needed('promotions.col.status', { words: false }),
    back: 'promotions.all',
    delete: 'promotions.delete',
    save: needed('promotions.save'),
  }),
  note: part('appDesigns.part.note'),
  locked: part('appDesigns.promotions.locked'),
  tabs: tabs({
    details: needed('promotions.tab.details'),
    // Its codes are nowhere else. Who does not want one of the others leaves out its button here.
    coupons: needed('promotions.coupons.title', { words: false }),
    redemptions: wordless('promotions.redemptions.title'),
    report: 'promotions.tab.report',
  }, { required: true, gap: 0 }),
  ...form,
  coupons: card('promotions.coupons.title', {
    add_box: needed('appDesigns.promotions.addBox', { words: false, span: true }),
    code: needed('promotions.coupons.newCode', { fixed: true, help: true }),
    add: needed('promotions.coupons.add', { fixed: true }),
    generate_box: wordless('appDesigns.promotions.generateBox', { span: true }),
    generate: needed('promotions.coupons.howMany', { fixed: true }),
    prefix: inPlace('promotions.coupons.prefix', { help: true }),
    generate_codes: needed('promotions.coupons.generate', { fixed: true }),
    search: inPlace('promotions.coupons.search'),
    ...columns({
      // Its code; `code` is the input for a new one.
      coupon: needed('promotions.coupons.col.code'),
      used: 'promotions.col.used',
      limit: 'promotions.coupons.col.limit',
      // It switches a code off.
      status: needed('promotions.col.status'),
      actions: needed('promotions.coupons.col.actions', { words: false }),
    }),
  }, { required: true }),
  redemptions: card('promotions.redemptions.title', columns({
    order: needed('promotions.redemptions.col.order'),
    customer: 'promotions.redemptions.col.customer',
    discount: 'promotions.redemptions.col.discount',
    date: 'promotions.redemptions.col.date',
  }), { required: true }),
  report: card('promotions.tab.report', {
    // The days its figures are of.
    from: needed('promotions.report.from', { fixed: true }),
    to: needed('promotions.report.to', { fixed: true }),
    export: inPlace('appDesigns.field.export', { words: false }),
    // The same word as a column of the table below.
    total_redemptions: 'appDesigns.promotions.totalRedemptions',
    orders: 'promotions.report.orders',
    discount_total: 'promotions.report.discountGiven',
    order_revenue: 'promotions.report.revenue',
    average_discount: 'promotions.report.average',
    ...columns({
      day: needed('promotions.report.day'),
      redemptions: 'promotions.redemptions.title',
      discount: 'promotions.redemptions.col.discount',
    }),
  }, { required: true }),
}
export const promotionLayout: PageLayout = { rows }
