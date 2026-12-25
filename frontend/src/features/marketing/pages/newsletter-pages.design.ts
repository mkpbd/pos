import { header, inPlace, list, needed, tabs, type PageParts } from '@/features/app-designs/parts'

/** /marketing/newsletter */
export const newsletterCampaignsParts: PageParts = {
  header: header({
    create: 'marketing.newCampaign',
  }),
  tabs: tabs(),
  table: list({
    heading: inPlace('appDesigns.field.title'),
    note: inPlace('appDesigns.field.description'),
    subscribers: inPlace('appDesigns.marketing.subscribers', { words: false }),
    subject: needed('marketing.newsletter.subject'),
    status: 'marketing.newsletter.status',
    sent: 'marketing.newsletter.sentCol',
    date: 'marketing.newsletter.date',
  }, { gap: 0 }),
}
