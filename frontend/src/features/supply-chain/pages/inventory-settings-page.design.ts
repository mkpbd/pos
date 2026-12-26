import { card, fields, header, needed, tabs, type PageParts } from '@/features/app-designs/parts'

/**
 * /inventory/settings: nowhere else can these be set, so both cards stay. What the form does not
 * take empty stays too; a list that is left out keeps what is saved.
 */
export const inventorySettingsParts: PageParts = {
  header: header(),
  tabs: tabs(),
  replenishment: card('supplyChain.settings.title', {
    ...fields({
      source_store_id: 'supplyChain.settings.centralStore',
      coverage_days: needed('supplyChain.settings.coverage'),
      velocity_days: needed('supplyChain.settings.velocity'),
      safety_days: needed('supplyChain.settings.safety'),
      forecast_method: 'supplyChain.settings.method',
      trend_min: needed('supplyChain.settings.trendAtLeast'),
      trend_max: needed('supplyChain.settings.trendAtMost'),
    }),
    save: needed('supplyChain.settings.save', { fixed: true }),
  }, { required: true, width: '48rem' }),
  write_off: card('inventory.writeOffSettings.title', {
    // The text below it says who may change it.
    ...fields({ write_off_approval_limit: needed('inventory.writeOffSettings.limit', { help: undefined }) }),
    save: needed('inventory.writeOffSettings.save', { fixed: true }),
  }, { required: true, width: '48rem', gap: 0 }),
}
