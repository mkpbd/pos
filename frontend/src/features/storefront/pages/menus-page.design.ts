import { fields, header, inPlace, needed, part, tabs, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/** /storefront/menus: the places on the left, the chosen menu on the right. */
export const menusParts: PageParts = {
  header: header(),
  tabs: tabs(),
  // The only way from one menu to another.
  locations: part('storeAdmin.menus.locations', {
    create: inPlace('storeAdmin.menus.createShort', { words: false }),
  }, { required: true, gap: 0 }),
  // It also says that the menus load, or that they could not.
  menu: part('appDesigns.menus.menu', {
    // The menu's own name, and whether the store shows it.
    heading: needed('appDesigns.field.heading', { words: false, fixed: true }),
    intro: inPlace('appDesigns.field.intro'),
    ...fields({ name: needed('storeAdmin.menus.name', { span: undefined }) }),
    rename: needed('storeAdmin.menus.rename'),
    is_active: 'storeAdmin.menus.shown',
    delete: 'storeAdmin.menus.delete',
    add_item: inPlace('storeAdmin.menuTree.addItem'),
    undo: inPlace('storeAdmin.menus.undo'),
    discard: inPlace('storeAdmin.menus.discard'),
    save: needed('storeAdmin.menus.saveItems', { fixed: true }),
  }, { required: true, gap: 0 }),
}

/** The places are 18rem wide on the page: more of the row on a laptop, or their names break. */
export const menusLayout: PageLayout = {
  rows: [{
    columns: [
      { width: { base: 25, laptop: 35, tablet: 100 }, parts: ['locations'] },
      { width: { base: 75, laptop: 65, tablet: 100 }, parts: ['menu'] },
    ],
  }],
}
