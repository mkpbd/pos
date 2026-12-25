import { header, inPlace, pagination, part, tabs, type PageParts } from '@/features/app-designs/parts'

/** /marketing/social */
export const socialParts: PageParts = {
  header: header({
    create: 'marketing.composer.newPost',
  }),
  tabs: tabs(),
  connection: part('appDesigns.marketing.connection'),
  posts: part('marketing.posts.title', {
    heading: inPlace('appDesigns.field.title'),
    status: inPlace('marketing.posts.show'),
    search: inPlace('appDesigns.field.search'),
  }, { required: true, gap: 0 }),
  pagination: { ...pagination, gap: 8 },
  app: part('marketing.metaApp.title', {}, { gap: 0 }),
}
