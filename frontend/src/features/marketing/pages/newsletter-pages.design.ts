import { card, fields, header, inPlace, list, needed, part, row, tabs, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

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

/** /marketing/newsletter/:campaignId, also `new` */
export const newsletterCampaignParts: PageParts = {
  header: header({
    back: inPlace('marketing.newsletter.back', { words: false }),
    status: inPlace('marketing.newsletter.status', { required: true, words: false }),
  }),
  // Once the sending has begun.
  progress: part('appDesigns.marketing.progress', {
    resume: needed('marketing.newsletter.resume'),
  }, { required: true }),
  email: card('marketing.newsletter.email', {
    required_note: 'common.requiredNote',
    ...fields({
      subject: needed('marketing.newsletter.subject'),
      body: needed('marketing.newsletter.message'),
    }),
    // The row they stand in is an item too: else it would stay below the message, wherever the subject goes.
    buttons: needed('appDesigns.marketing.draftButtons', { words: false }),
    save: needed('marketing.newsletter.saveDraft', { fixed: true }),
    delete: inPlace('marketing.newsletter.deleteDraft'),
  }, { required: true }),
  preview: part('marketing.newsletter.preview', {
    heading: inPlace('appDesigns.field.heading'),
  }),
  // A saved draft only.
  send: card('marketing.newsletter.send', {
    test: wordless('marketing.newsletter.testForm'),
    email: needed('marketing.newsletter.testTo', { fixed: true, help: true }),
    send_test: needed('marketing.newsletter.sendTest', { fixed: true }),
    send: needed('marketing.newsletter.confirm.send', { words: false }),
    no_subscribers: 'marketing.newsletter.noConfirmed',
  }, { required: true }),
}
export const newsletterCampaignLayout: PageLayout = { rows: [row('tablet', [50, 'email'], [50, 'preview', 'send'])] }
