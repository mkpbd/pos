import { header, inPlace, part, tabs, type PageParts } from '@/features/app-designs/parts'

/** /storefront/festivals */
export const festivalsParts: PageParts = {
  header: header(),
  tabs: tabs(),
  table: part('appDesigns.part.list', {
    heading: inPlace('appDesigns.field.title'),
    note: inPlace('appDesigns.field.description'),
    help: inPlace('appDesigns.part.note'),
  }, { required: true, gap: 0 }),
}
