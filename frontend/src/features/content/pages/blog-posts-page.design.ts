import { filters, header, list, needed, pagination, part, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /content/blog */
export const blogPostsParts: PageParts = {
  header: header({
    categories: 'content.blog.categories',
    create: 'content.blog.new',
  }),
  tabs: tabs(),
  views: part('content.blog.statusTabs'),
  filters: filters({
    search: 'appDesigns.field.search',
    category: wordless('content.blog.category'),
  }),
  table: list({
    post: needed('content.blog.post'),
    category: 'content.blog.category',
    status: 'content.status',
    author: 'content.blog.author',
    publish_date: 'content.blog.publishDate',
  }),
  pagination,
}
