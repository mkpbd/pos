import { card, header, inPlace, needed, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /storefront/homepage: the sections of the store's homepage, each with the same buttons. */
export const homepageParts: PageParts = {
  header: header(),
  tabs: tabs(),
  // It also says that the sections load, or that they could not.
  sections: card('storeAdmin.homepage.title', {
    preview: inPlace('storeAdmin.homepage.preview'),
    add: inPlace('storeAdmin.section.add'),
    // It says what the store shows now.
    state: needed('appDesigns.homepage.state', { words: false, fixed: true }),
    shown: wordless('appDesigns.homepage.shown'),
    move: wordless('appDesigns.homepage.move'),
    edit: needed('appDesigns.homepage.edit', { words: false }),
    copy: wordless('appDesigns.homepage.copy'),
    delete: wordless('appDesigns.homepage.delete'),
  }, { required: true, gap: 0 }),
}
