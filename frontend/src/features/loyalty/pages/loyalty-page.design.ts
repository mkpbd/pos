import { card, fields, header, needed, part, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/** /loyalty: one form over its cards. What it does not take empty stays; the first and third input name the shop's currency. */
export const loyaltyParts: PageParts = {
  header: header(),
  // It also says that the program loads, or that it could not.
  rules: card('loyalty.rules', {
    ...fields({
      is_enabled: needed('loyalty.enabled', { help: undefined }),
      spend_amount: needed('appDesigns.loyalty.spend', { words: false }),
      points_per_spend: needed('loyalty.earns'),
      point_value: needed('appDesigns.loyalty.pointValue', { words: false }),
      min_redeem_points: needed('loyalty.minRedeem'),
    }),
    example: wordless('appDesigns.loyalty.example', { span: true }),
    ...fields({
      expiry_months: 'loyalty.expiry',
      birthday_points: needed('loyalty.birthday'),
    }),
  }, { required: true }),
  tiers: card('loyalty.tiers', {
    // Every tier has the three.
    tier_name: needed('loyalty.tier.name', { fixed: true, help: true }),
    tier_min_points: needed('loyalty.tier.minPoints', { fixed: true, help: true }),
    tier_bonus_percent: needed('loyalty.tier.bonus', { fixed: true, help: true }),
    add: needed('loyalty.tier.add', { fixed: true }),
  }, { required: true }),
  actions: part('appDesigns.part.windowButtons', { save: needed('common.save', { fixed: true }) }, { required: true }),
  // It leads to the customers.
  note: part('appDesigns.part.note', {}, { gap: 0 }),
}

export const loyaltyLayout: PageLayout = { width: '48rem' }
