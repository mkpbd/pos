import { header, inPlace, list, needed, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /content/newsletter */
export const subscribersParts: PageParts = {
  header: header({
    campaigns: 'content.newsletter.campaigns',
    export: wordless('appDesigns.field.export'),
    export_csv: 'content.newsletter.exportCsv',
  }),
  tabs: tabs(),
  table: list({
    heading: inPlace('appDesigns.field.title'),
    note: inPlace('appDesigns.field.description'),
    search: inPlace('appDesigns.field.search'),
    status_filter: inPlace('appDesigns.field.statusFilter', { words: false }),
    email: needed('content.newsletter.email'),
    status: 'content.status',
    signed_up: 'content.newsletter.signedUp',
    confirmed: 'content.newsletter.confirmed',
  }, { gap: 0 }),
}
