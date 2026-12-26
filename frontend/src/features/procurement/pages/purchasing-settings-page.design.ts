import { card, columns, fields, header, needed, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/**
 * /purchasing/settings: nowhere else can these be set, so both cards stay. What the form does not
 * take empty stays too; a switch that is left out keeps what is saved.
 */
export const purchasingSettingsParts: PageParts = {
  header: header(),
  tabs: tabs(),
  approval: card('procurement.settings.title', {
    // It names the shop's currency, and so do the first two inputs.
    intro: wordless('appDesigns.field.intro', { fixed: true }),
    ...fields({
      auto_approve_limit: needed('procurement.branchLimits.col.auto', { words: false }),
      manager_limit: needed('procurement.branchLimits.col.manager', { words: false }),
      price_tolerance_percent: needed('procurement.settings.tolerance'),
      // The text below it says the limit above.
      require_po_approval: needed('procurement.settings.requirePo', { help: undefined }),
      inspection_required: 'procurement.settings.inspection',
    }),
    save: needed('procurement.settings.save', { fixed: true }),
  }, { required: true, width: '48rem' }),
  branch_limits: card('procurement.branchLimits.title', columns({
    branch: needed('procurement.branchLimits.col.branch'),
    // A branch's limits are written in these two.
    auto_approve_limit: needed('procurement.branchLimits.col.auto'),
    manager_limit: needed('procurement.branchLimits.col.manager'),
    actions: needed('procurement.branchLimits.col.actions', { words: false }),
  }), { required: true, width: '48rem', gap: 0 }),
}
