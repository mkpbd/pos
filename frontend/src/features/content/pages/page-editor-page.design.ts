import { card, fields, header, inPlace, needed, part, row, type PageLayout, type PageParts } from '@/features/app-designs/parts'

const text = part('content.text', {
  required_note: 'common.requiredNote',
  ...fields({
    title: needed('content.titleLabel'),
    slug: needed('content.address', { help: undefined }),
    body_html: { label: 'content.pages.bodyLabel', help: undefined },
    // A ready-made text fills them too, with gaps to be filled in.
    translations: needed('appDesigns.field.translations', { words: false, help: undefined }),
  }),
}, { required: true })

const side: PageParts = {
  publishing: part('content.publishing', {
    heading: inPlace('appDesigns.field.heading'),
    ...fields({
      status: needed('content.status'),
      published_at: 'content.publishAt',
      template: 'content.pages.layout',
    }),
  }, { required: true }),
  seo: card('content.searchEngines', fields({
    seo_title: 'content.seoTitle',
    seo_description: { label: 'content.metaDescription', help: undefined },
  })),
  css: card('content.pages.css.title', fields({
    custom_css: 'content.pages.css.label',
  })),
  design: part('content.pages.design.title', {
    heading: inPlace('appDesigns.field.heading'),
  }),
}

/** /content/pages/new */
export const newContentPageParts: PageParts = {
  header: header({
    back: 'content.pages.all',
    save: needed('content.pages.create'),
  }),
  starters: card('content.pages.starter.title', {
    about: 'content.pages.starter.about',
    contact: 'content.pages.starter.contact',
    faq: 'content.pages.starter.faq',
    returns: 'content.pages.starter.returns',
    delivery: 'content.pages.starter.delivery',
    privacy: 'content.pages.starter.privacy',
    terms: 'content.pages.starter.terms',
  }),
  text,
  ...side,
}

/** /content/pages/:pageId */
export const contentPageParts: PageParts = {
  header: header({
    back: 'content.pages.all',
    view: 'content.viewInStore',
    save: needed('content.pages.save'),
  }),
  text,
  ...side,
  delete: part('content.pages.delete', {
    delete: needed('content.pages.delete'),
  }),
}

export const newContentPageLayout: PageLayout = { rows: [row('tablet', [70, 'text'], [30, 'publishing', 'seo', 'css', 'design'])] }
export const contentPageLayout: PageLayout = { rows: [row('tablet', [70, 'text'], [30, 'publishing', 'seo', 'css', 'design', 'delete'])] }
