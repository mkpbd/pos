import { card, fields, header, inPlace, needed, part, row, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/** Its button says what it will do now: save a draft, publish, schedule. */
const save = needed('common.save', { words: false })

const editor: PageParts = {
  text: part('content.text', {
    required_note: 'common.requiredNote',
    ...fields({
      title: needed('content.titleLabel', { help: undefined }),
      slug: needed('content.address', { help: undefined }),
      excerpt: { label: 'content.blog.excerpt', help: undefined },
      body_html: { label: 'content.blog.bodyLabel', help: undefined },
      translations: wordless('appDesigns.field.translations', { help: undefined }),
    }),
  }, { required: true }),
  publishing: part('content.publishing', {
    heading: inPlace('appDesigns.field.heading'),
    ...fields({
      status: needed('content.status', { words: false, help: undefined }),
      published_at: needed('content.publishAt', { help: undefined }),
      category_id: { label: 'content.blog.category', help: undefined },
      cover_media_id: { label: 'content.blog.cover', help: undefined },
    }),
  }, { required: true }),
  seo: card('content.searchEngines', fields({
    seo_title: { label: 'content.seoTitle', help: undefined },
    seo_description: { label: 'content.metaDescription', help: undefined },
  })),
}

/** /content/blog/new */
export const newBlogPostParts: PageParts = {
  header: header({
    back: 'content.blog.allPosts',
    save,
  }),
  ...editor,
}
export const newBlogPostLayout: PageLayout = { rows: [row('tablet', [70, 'text'], [30, 'publishing', 'seo'])] }

/** /content/blog/:postId */
export const blogPostParts: PageParts = {
  header: header({
    back: 'content.blog.allPosts',
    view: 'content.viewInStore',
    preview: 'content.preview',
    save,
  }),
  ...editor,
  delete: part('content.blog.delete', {
    delete: needed('content.blog.delete'),
  }),
}
export const blogPostLayout: PageLayout = { rows: [row('tablet', [70, 'text'], [30, 'publishing', 'seo', 'delete'])] }
