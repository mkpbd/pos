import { columns, fields, header, inPlace, lockedCard, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/** /settings/tills: which devices may sell, so nothing can be left out. */
export const tillsParts: PageParts = {
  header: header(),
  this_device: lockedCard('tills.thisDevice', {
    set_up_again: inPlace('tills.setUpAgain'),
    ...fields({
      store_id: 'tills.store',
      name: 'tills.name',
    }),
    set_up: inPlace('tills.setUp'),
    cancel: inPlace('appDesigns.field.cancel'),
  }),
  // It also says that the tills load, that they could not, or that there are none.
  tills: lockedCard('tills.all', {
    ...columns({
      till: 'tills.col.till',
      store: 'tills.col.store',
      last_used: 'tills.col.lastUsed',
      set_up_by: 'tills.col.setUpBy',
      status: 'tills.col.status',
      actions: wordless('tills.col.actions'),
    }),
    revoke: inPlace('tills.revoke'),
  }),
}

export const tillsLayout: PageLayout = { width: '64rem' }
