import { lazy, Suspense } from 'react'
import { Link } from 'react-router'
import { cn } from '@/lib/utils'
import { HeaderSearch } from '../../components/header-search'
import { useLocale } from '../../i18n/locale'
import { DraftPlaceholder } from '../preview-mark'
import { PAGE_PART_TEXT_LIMITS, isNotFoundPartType, isPostPartType, type NotFoundPartType } from '../templates/page-parts'
import { useStorePage } from '../templates/runtime'
import type { RenderElement } from '../types'
import { useIsCanvas } from './canvas-sample'
import { bool, isObject, PRIMARY_BUTTON, SECONDARY_BUTTON, str } from './shared'

/*
 * PP1: the blog post page's and the "page not found" page's own parts (only in their templates).
 * A post part reads the post the route loaded (../templates/runtime), never a payload; the editor
 * canvas gives it its sample post and nothing is fetched there. Each draws its root with
 * `data-b={id}`.
 */

const PostPartView = lazy(() => import('../../blog/post-parts').then((m) => ({ default: m.PostPartView })))

/** What the canvas draws where a part has nothing to show for the sample (so it can still be picked). */
function CanvasOutline({ element, sample }: { element: RenderElement; sample: boolean }) {
  const { t } = useLocale()
  return (
    <div data-b={element.id} className="flex min-h-16 flex-col gap-2 rounded-sf-card border-2 border-dashed border-sf-border p-4 text-sm text-sf-text" data-testid="template-outline">
      <p className="font-semibold text-sf-heading">{t('content.builder.template.post')}</p>
      {!sample && <p>{t('content.builder.template.noSample')}</p>}
    </div>
  )
}

export function PagePartContent({ element }: { element: RenderElement }) {
  if (isNotFoundPartType(element.type)) return <NotFoundPart element={element} type={element.type} />
  if (isPostPartType(element.type)) return <PostPart element={element} />
  return null
}

function PostPart({ element }: { element: RenderElement }) {
  const runtime = useStorePage()
  const canvas = useIsCanvas()
  const { t } = useLocale()
  const post = canvas ? (runtime?.sample?.post ?? null) : (runtime?.post?.post ?? null)
  if (!post) return canvas ? <CanvasOutline element={element} sample={false} /> : <DraftPlaceholder element={element} />
  return (
    <Suspense
      fallback={
        <div data-b={element.id} role="status" className="min-h-12">
          <span className="sr-only">{t('content.loading')}</span>
        </div>
      }
    >
      <PostPartView element={element} post={post} preview={canvas || runtime?.post?.preview === true} canvas={canvas} empty={canvas ? <CanvasOutline element={element} sample /> : null} />
    </Suspense>
  )
}

/** "Page not found": the heading and message, the search box, the way back to the shop and home — each a part. */
function NotFoundPart({ element, type }: { element: RenderElement; type: NotFoundPartType }) {
  const { t, digits } = useLocale()
  const p: Record<string, unknown> = isObject(element.props) ? element.props : {}
  const own = (key: string) => str(p[key]).slice(0, PAGE_PART_TEXT_LIMITS[type][key]).trim()
  const root = { 'data-b': element.id, 'data-testid': `builder-${type.replaceAll('_', '-')}` }
  if (type === 'not_found_text') {
    const text = own('text')
    return (
      <div {...root} className="b-not-found-part flex w-full flex-col items-center gap-4 text-center">
        {bool(p.show_code, true) && (
          <p aria-hidden className="font-heading text-7xl font-extrabold text-sf-accent">
            {digits('404')}
          </p>
        )}
        <h1 className="sf-heading-case text-3xl font-bold">{own('heading') || t('content.notFound.title')}</h1>
        {text && <p className="mx-auto max-w-md whitespace-pre-line">{text}</p>}
      </div>
    )
  }
  if (type === 'not_found_search') {
    return (
      <div {...root} className="b-not-found-part w-full">
        <div className="mx-auto w-full max-w-md">
          <HeaderSearch />
        </div>
      </div>
    )
  }
  const shop = bool(p.show_shop, true)
  const home = bool(p.show_home, true)
  return (
    <nav {...root} aria-label={t('content.notFound.links')} className="b-not-found-part flex w-full flex-wrap justify-center gap-3">
      {shop && (
        <Link to="/shop" className={PRIMARY_BUTTON}>
          {own('shop_label') || t('content.notFound.shop')}
        </Link>
      )}
      {home && (
        <Link to="/" className={cn(shop ? SECONDARY_BUTTON : PRIMARY_BUTTON)}>
          {own('home_label') || t('content.notFound.back')}
        </Link>
      )}
    </nav>
  )
}
