import { useId, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Breadcrumbs } from '../catalog/breadcrumbs'
import { bool, isObject, str } from '../builder/elements/shared'
import { PAGE_PART_TEXT_LIMITS, isPostPartType } from '../builder/templates/page-parts'
import type { RenderElement } from '../builder/types'
import { MediaImage } from '../components/media-image'
import { RichText } from '../components/rich-text'
import { cn } from '@/lib/utils'
import { useLocale } from '../i18n/locale'
import { rich } from '../i18n/rich'
import { ShareBar } from '../social/share-bar'
import type { BlogPostDetail, Breadcrumb } from '../types'
import { BlogGrid, CategoryChip, PostMeta } from './blog-card'
import { AdjacentLink } from './blog-pages'
import { blogCategoryUrl, blogPostUrl } from './display'

/*
 * PP1: the blog post page's parts, each drawn by the post page's own pieces from the post the
 * route loaded (never from a payload). `empty`: what stands in for a part that has nothing to show
 * for this post — the editor canvas gives an outline, the store nothing.
 */

/** The post page's reading width, on what a part holds: the builder caps a part's own width at its column. */
const NARROW = 'mx-auto w-full max-w-3xl'

export function PostPartView({ element, post, preview, canvas = false, empty = null }: { element: RenderElement; post: BlogPostDetail; preview: boolean; canvas?: boolean; empty?: ReactNode }) {
  const { t } = useLocale()
  const headingId = useId()
  const type = element.type
  if (!isPostPartType(type)) return null
  const p: Record<string, unknown> = isObject(element.props) ? element.props : {}
  const root = { 'data-b': element.id, 'data-testid': `builder-${type.replace('_', '-')}` }

  if (type === 'post_header') {
    const crumbs: Breadcrumb[] = [{ name: t('blog.home'), url: '/' }, { name: t('blog.title'), url: '/blog' }]
    if (post.category) crumbs.push({ name: post.category.name, url: blogCategoryUrl(post.category.slug) })
    crumbs.push({ name: post.title, url: null })
    return (
      <header {...root} className="b-post-part w-full">
        <div className={cn(NARROW, 'flex flex-col gap-4')}>
          {bool(p.show_breadcrumbs, true) && <Breadcrumbs items={crumbs} />}
          {bool(p.show_category, true) && post.category && (
            <div>
              <CategoryChip category={post.category} />
            </div>
          )}
          {bool(p.show_title, true) && <h1 className="text-3xl leading-tight font-extrabold lg:text-5xl">{post.title}</h1>}
          {bool(p.show_meta, true) && <PostMeta post={post} />}
        </div>
      </header>
    )
  }
  if (type === 'post_cover') {
    if (!post.cover) return empty
    return (
      <div {...root} className="b-post-part w-full">
        <MediaImage media={post.cover} alt="" priority sizes="(min-width: 768px) 768px, 100vw" className={cn(NARROW, 'aspect-[16/9] rounded-sf-card object-cover')} />
      </div>
    )
  }
  if (type === 'post_content') {
    return (
      <div {...root} className="b-post-part w-full">
        <RichText html={post.body_html} className={NARROW} />
      </div>
    )
  }
  if (type === 'post_share') {
    // P2b: not on a staff preview of a draft or scheduled post (the canvas shows it: it is the design).
    if (preview && !canvas) return null
    return (
      <div {...root} className="b-post-part w-full">
        <ShareBar target={{ url: blogPostUrl(post.slug), title: post.title, image: post.cover?.url ?? null }} label={t('social.share.post')} className={NARROW} />
      </div>
    )
  }
  if (type === 'post_navigation') {
    const filed = bool(p.show_filed, true) && post.category
    const adjacent = bool(p.show_adjacent, true) && (post.prev || post.next)
    if (!filed && !adjacent) return empty
    return (
      <div {...root} className="b-post-part w-full">
        <div className={cn(NARROW, 'flex flex-col gap-6')}>
          {filed && post.category && (
            <p className="text-sm">
              {rich(t('blog.filedUnder'), {
                category: (
                  <Link to={blogCategoryUrl(post.category.slug)} className="font-semibold text-sf-link hover:underline">
                    {post.category.name}
                  </Link>
                ),
              })}
            </p>
          )}
          {adjacent && (
            <nav aria-label={t('blog.morePosts')} className="grid gap-4 sm:grid-cols-2">
              {post.prev && <AdjacentLink post={post.prev} direction="prev" />}
              {post.next && <AdjacentLink post={post.next} direction="next" />}
            </nav>
          )}
        </div>
      </div>
    )
  }
  const related = post.related.slice(0, 3)
  if (related.length === 0) return empty
  const title = str(p.title).slice(0, PAGE_PART_TEXT_LIMITS.post_related.title).trim() || t('blog.related')
  return (
    <section {...root} aria-labelledby={headingId} className="b-post-part w-full">
      <h2 id={headingId} className="mb-8 text-center text-3xl font-extrabold">
        {title}
      </h2>
      <BlogGrid posts={related} headingLevel={3} centered />
    </section>
  )
}
