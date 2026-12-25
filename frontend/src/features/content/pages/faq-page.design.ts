import { header, inPlace, part, tabs, type PageParts } from '@/features/app-designs/parts'

/** /content/faq */
export const faqParts: PageParts = {
  header: header({
    create: 'content.faq.new',
  }),
  tabs: tabs(),
  table: part('appDesigns.part.list', {
    heading: inPlace('appDesigns.field.title'),
    note: inPlace('appDesigns.field.description'),
  }, { required: true, gap: 0 }),
}
