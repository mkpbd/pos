// One coupon promotion with its codes, for walks on the page of one promotion.
// Use: mockAppDesigns(page, { …, answers: promotionAnswers(sent) }); `sent` collects the bodies of PATCH /coupons/{id}.
const envelope = (data, meta = {}) => ({ success: true, data, meta: { request_id: 'run', ...meta } })
const paged = (rows) => envelope(rows, { pagination: { current_page: 1, per_page: 25, total: rows.length, last_page: 1 } })

export const COUPONS = [
  { id: 'k-1', code: 'SAVE10', usage_limit: 50, used_count: 3, is_active: true, created_at: '2026-12-20T08:00:00+00:00' },
  { id: 'k-2', code: 'EID-7QK2', usage_limit: null, used_count: 0, is_active: true, created_at: '2026-12-21T08:00:00+00:00' },
]
export const PROMOTION = {
  id: 'p-1', name: 'Winter saver', type: 'percent', value: '10.00', scope: 'order', trigger: 'coupon', starts_at: null, ends_at: null, is_active: true, state: 'active',
  coupon_count: COUPONS.length, redemption_count: 3, discount_total: '450.00', show_countdown: false, channels: ['online'], description: null, min_subtotal: null, max_discount: null,
  usage_limit: null, usage_limit_per_customer: null, targets: [], coupons_preview: COUPONS.map((c) => c.code), created_at: '2026-12-20T08:00:00+00:00', updated_at: '2026-12-20T08:00:00+00:00', translations: {},
}

export const promotionAnswers = (sent) => ({
  [`GET /promotions/${PROMOTION.id}`]: () => envelope(PROMOTION),
  [`GET /promotions/${PROMOTION.id}/coupons`]: () => paged(COUPONS),
  ...Object.fromEntries(COUPONS.map((c) => [`PATCH /coupons/${c.id}`, (_q, body) => {
    sent.push(body)
    return envelope({ ...c, ...body })
  }])),
})
