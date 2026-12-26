import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ImageIcon } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { cn } from '@/lib/utils'
import { BootstrapContext, storefrontKeys } from '../../api'
import { NoticeProvider } from '../../components/notice-provider'
import { useDictionary } from '../../i18n/dictionaries'
import { buildLocaleValue, LocaleContext, useT } from '../../i18n/locale'
import { parseLocale, setLocaleRuntime, type Locale } from '../../i18n/runtime'
import { useThemeFonts } from '../../font-loader'
import type { FontSource } from '../../fonts'
import { formatPrice } from '../../money'
import { applyCssVars, applyDataAttributes, themeDataAttributes, themeToCssVars } from '../../theme'
import type { StorefrontBootstrap, StorefrontTheme } from '../../types'
import { PageRenderer } from '../page-renderer'
import { CanvasProductScope } from './preview-product'
import { PhoneHeader } from '../phone-header'
import { hasPhoneSettings } from '../phone-settings'
import { PopupFrame } from '../popups/popup-frame'
import { motionTargets } from '../compile-styles'
import { motionAllowed, playMotionScope } from '../motion'
import { itemAt, runScrollPreview } from './scroll-preview'
import { MotionModeCtx } from '../motion-pause'
import { NODE_ID } from '../registry'
import type { BuilderPage, Device, RenderColumn, RenderElement, RenderPageSection, RenderSection } from '../types'
import { normalizeStorePopupSettings } from '../validate'
import { isBuilderPayload } from '../payload'
import {
  CANVAS_SURROUNDINGS,
  envelope,
  isEditorShortcut,
  readCanvasProduct,
  readPreviewProduct,
  readParentMessage,
  type CanvasMessage,
  type CanvasProduct,
  type CanvasSurroundings,
  type ChromePart,
  type ParentMessage,
  type Rect,
} from './protocol'
import { inkOf, wordsOf } from './ink'
import { sanitizeHtml } from './sanitize'
import { stableFrame } from './stable-frame'
import { FormatBar } from './format-bar'
import { mergeThemeSettings, type CanvasThemeSettings } from './theme-override'
import { isEditUi, useCanvasEditing } from './use-canvas-editing'
import { createTouchTargets, SMALL_TAP_CSS } from './touch-targets'
import { audienceVerdicts } from '../audience/nodes'
import type { PreviewContext } from '../audience/types'
import { StorePageCtx, type StorePageRuntime } from '../templates/runtime'
import { readPageContext, readSample } from '../templates/sample'

/*
 * The store builder canvas (B2), inside the editor's iframe at /admin/builder-canvas. It draws the
 * draft the editor sends with the storefront's own renderer, theme and language, and reports
 * back where every node is (`rects`), what was clicked or hovered and the editor's shortcut keys.
 * It is display-only: clicks never reach links, buttons or forms; nothing is fetched from the
 * store API (the query client is offline, see ./main.tsx).
 */

type RenderFrame = Extract<ParentMessage, { type: 'render' }>
type InitFrame = Extract<ParentMessage, { type: 'init' }>

const noop = () => {}

/** B14: no sample yet (live text shows where its value goes; the main parts are outlined). */
const NO_SAMPLE: StorePageRuntime = { context: null, sample: null, canvas: true }

/** Text and custom HTML elements from the unsaved draft are cleaned here too (the canvas shares the admin's origin). */
function cleanSections(sections: RenderPageSection[]): RenderPageSection[] {
  const element = (node: RenderElement): RenderElement => {
    if (node.type === 'text' || node.type === 'custom_html') return { ...node, props: { ...node.props, html: sanitizeHtml(String(node.props?.html ?? ''), { dropClassAndId: node.type === 'custom_html' }) } } as RenderElement
    if ('columns' in node && Array.isArray(node.columns)) return { ...node, columns: node.columns.map(column) } as RenderElement
    return node
  }
  const column = (col: RenderColumn): RenderColumn => ({ ...col, elements: Array.isArray(col.elements) ? col.elements.map(element) : [] })
  // B9: an unavailable global section reference has no columns (drawn as a placeholder).
  // B22c: a section kept from the last frame (stableFrame) keeps its cleaned copy too.
  return (Array.isArray(sections) ? sections : []).map((section) => {
    if (section.type === 'global_section') return section
    let clean = CLEANED.get(section)
    if (!clean) {
      clean = { ...section, columns: Array.isArray(section.columns) ? section.columns.map(column) : [] }
      CLEANED.set(section, clean)
    }
    return clean
  })
}

const CLEANED = new WeakMap<RenderPageSection, RenderPageSection>()
const NO_MEDIA: BuilderPage['media'] = {}
const NO_DATA: BuilderPage['data'] = {}

const safeIds = (ids: readonly (string | null | undefined)[]) => ids.filter((id): id is string => typeof id === 'string' && NODE_ID.test(id))

/** Outlines for the selection, hover and nodes with problems; ids are checked against the id pattern before they reach a selector. */
function outlineCss(frame: RenderFrame | null, dropTarget: string | null = null): string {
  if (!frame) return ''
  const rules: string[] = []
  // B10: the image or background a dragged picture would replace.
  const [drop] = safeIds([dropTarget])
  if (drop) rules.push(`[data-b="${drop}"]{outline:3px dashed #16a34a !important;outline-offset:-3px}`)
  const [selection] = safeIds([frame.selection])
  const [hover] = safeIds([frame.hover])
  for (const id of safeIds(frame.errors ?? [])) rules.push(`[data-b="${id}"]{outline:2px solid #dc2626 !important;outline-offset:-2px}`)
  if (hover && hover !== selection) rules.push(`[data-b="${hover}"]{outline:1px dashed var(--builder-accent) !important;outline-offset:-1px}`)
  if (selection) rules.push(`[data-b="${selection}"]{outline:2px solid var(--builder-accent) !important;outline-offset:-2px}`)
  // CB4: the clicked field (or part of the whole form) inside the selected checkout item.
  const [picked] = safeIds([frame.picked])
  if (selection && picked) rules.push(`[data-b="${selection}"] .b-picks [data-builder-item="${picked}"],.b-picks[data-b="${selection}"] [data-builder-item="${picked}"]{outline:2px solid var(--builder-accent) !important;outline-offset:4px;border-radius:2px}`)
  // U1: a table's column is picked as one: lines beside its cells instead of a box around each.
  if (selection && picked) {
    const cell = `[data-b="${selection}"].b-picks :is(th,td)[data-builder-item="${picked}"]`
    rules.push(`${cell}{outline:0 !important;border-radius:0;background:color-mix(in srgb,var(--builder-accent) 8%,transparent);box-shadow:inset 2px 0 var(--builder-accent),inset -2px 0 var(--builder-accent)}`)
  }
  return rules.join('\n')
}

/** B13 "Preview as": nodes the previewed shopper would not see are faded (still selectable). */
function audienceCss(hidden: readonly string[]): string {
  return safeIds(hidden)
    .map((id) => `[data-b="${id}"]{opacity:.35 !important}`)
    .join('\n')
}

/** Editor-only affordances: empty columns get room to drop into; nothing looks clickable. */
const EDITOR_CSS = `
:root{--builder-accent:#2563eb} /* B23b: mirrors the admin builder-accent token (light value: the store page is light) */
.b-col:empty{min-height:72px;outline:1px dashed #94a3b8;outline-offset:-6px;background:repeating-linear-gradient(135deg,transparent 0 8px,rgba(148,163,184,.12) 8px 16px)}
.b-page a,.b-page button,.b-page input,.b-page label{cursor:default}
html{scroll-behavior:auto}
.b-picks [data-builder-item]:hover:not(:has([data-builder-item]:hover)){outline:1px dashed var(--builder-accent);outline-offset:4px;border-radius:2px}
.b-picks :is(th,td)[data-builder-item]:hover:not(:has([data-builder-item]:hover)){outline-offset:-2px;border-radius:0}
.b-app-part.b-picks :disabled:not(fieldset){pointer-events:none} /* U5: a switched-off control sends no click; what is around it does */
.b-page [data-b-global]:not(.b-sticky){position:relative}
.b-page [data-b-global]::before{content:"Global section";position:absolute;top:6px;right:6px;z-index:40;max-width:60%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;border-radius:4px;background:#4c1d95;color:#fff;font:600 11px/1.4 system-ui,sans-serif;padding:2px 8px;pointer-events:none}
.b-page [data-b-global][data-b-global-title]::before{content:"Global section · " attr(data-b-global-title)}
.b-page [data-b-global]{box-shadow:inset 0 0 0 1px #8b5cf6}
[data-b-editing]{outline:2px solid #7c3aed !important;outline-offset:3px;cursor:text !important;-webkit-user-select:text;user-select:text;min-width:1ch}
[data-b-editing] *{cursor:text !important}
${SMALL_TAP_CSS}
`

const PRODUCT_TYPES = new Set(['product_grid', 'product_carousel', 'product_tabs', 'hot_deals', 'category_strip', 'brand_strip', 'blog_posts'])

/** A grey shape of the element's type while its data loads. */
/** R24: what an empty Image says on the canvas; a click on it opens the picture picker (`image-replace`). */
function ChooseImageHint() {
  const t = useT()
  return (
    <span data-b-choose-image="" data-testid="canvas-choose-image" className="inline-flex cursor-pointer items-center gap-2 rounded bg-white/90 px-3 py-1.5 text-sm text-neutral-600 shadow">
      <ImageIcon className="size-4" aria-hidden />
      {t('content.builder.canvas.chooseImage')}
    </span>
  )
}

/** R24: the words in an empty column (editor CSS; `content` takes a quoted CSS string). */
function emptyColumnCss(text: string): string {
  const quoted = `"${text.replace(/[\\"]/g, '\\$&').replace(/[\r\n]+/g, ' ')}"`
  return `.b-col:empty::before{content:${quoted};display:flex;align-items:center;justify-content:center;min-height:72px;padding:0 12px;text-align:center;font:14px/1.4 system-ui,sans-serif;color:#64748b;pointer-events:none}`
}

function Skeleton({ element }: { element: RenderElement }) {
  const bar = 'rounded bg-neutral-200'
  let body: ReactNode
  if (element.type === 'hero_slider') body = <div className={`${bar} h-72 w-full`} />
  else if (element.type === 'banner_grid') body = <div className="grid grid-cols-3 gap-4">{[0, 1, 2].map((i) => <div key={i} className={`${bar} h-40`} />)}</div>
  else if (PRODUCT_TYPES.has(element.type)) {
    body = (
      <>
        <div className={`${bar} mx-auto mb-6 h-7 w-56`} />
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className={`${bar} h-48`} />)}</div>
      </>
    )
  } else body = <div className="space-y-3"><div className={`${bar} h-6 w-1/2`} /><div className={`${bar} h-4 w-full`} /><div className={`${bar} h-4 w-5/6`} /></div>
  return (
    <div data-b={element.id} data-testid="canvas-skeleton" aria-busy="true" className="mx-auto max-w-sf animate-pulse px-4 py-10">
      {body}
    </div>
  )
}

/* ----------------------------------------------------------------------------------------------
 * B4: the faded page around a header, footer or zone
 * -------------------------------------------------------------------------------------------- */

const block = 'rounded bg-neutral-300'
const faded = 'pointer-events-none select-none opacity-50'
const sampleLabel = 'text-xs font-semibold tracking-wide text-neutral-500 uppercase'

/** A faded band of the page around the document; `testId` tells tests the parts before and after it apart. */
function Sample({ label, children, testId = 'canvas-sample' }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div aria-hidden="true" data-testid={testId} className={`${faded} bg-neutral-50 py-8`}>
      <div className="mx-auto max-w-sf px-4">
        <p className={`mb-4 ${sampleLabel}`}>{label}</p>
        {children}
      </div>
    </div>
  )
}

/** The chrome parts the editor sent (null = not drawn); only well-formed, non-empty payloads. */
type Chrome = { header: BuilderPage | null; footer: BuilderPage | null }
const NO_CHROME: Chrome = { header: null, footer: null }
const chromePage = (value: unknown): BuilderPage | null => (isBuilderPayload(value) && value.sections.length > 0 ? value : null)

/**
 * B24b: the store's header or footer around a page, dimmed and read-only (inert: clicks and
 * focus pass it by, the canvas's click handler ignores it) with an "Edit header" / "Edit footer"
 * chip that asks the editor to open that document. Phones get the phone header.
 */
function StoreChrome({ part, page, device }: { part: ChromePart; page: BuilderPage; device: Device }) {
  const t = useT()
  const label = t(part === 'header' ? 'content.builder.canvas.editHeader' : 'content.builder.canvas.editFooter')
  return (
    <div data-canvas-chrome={part} data-testid={`canvas-chrome-${part}`} className="relative">
      <div inert aria-hidden="true" className={faded}>
        {part === 'header' && device === 'mobile' ? (
          <PhoneHeader page={page} scope="header" testId="canvas-chrome-header-page" />
        ) : (
          <PageRenderer page={page} scope={part} device={device} motion={false} testId={`canvas-chrome-${part}-page`} />
        )}
      </div>
      <button
        type="button"
        data-canvas-chip={part}
        className="absolute top-2 right-2 z-[60] rounded-full bg-violet-700 px-3 py-1 text-xs font-semibold text-white shadow-md hover:bg-violet-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700"
      >
        {label}
      </button>
    </div>
  )
}

function PageSample() {
  const t = useT()
  return (
    <Sample label={t('content.builder.canvas.page')}>
      <div className={`${block} mb-6 h-56 w-full`} />
      <div className="mb-6 grid grid-cols-3 gap-4">{[0, 1, 2].map((i) => <div key={i} className={`${block} h-32`} />)}</div>
      <div className="space-y-2"><div className={`${block} h-4 w-2/3`} /><div className={`${block} h-4 w-1/2`} /></div>
    </Sample>
  )
}

function GridSample() {
  const t = useT()
  return (
    <Sample label={t('content.builder.canvas.grid')}>
      <div className="mb-4 flex items-center justify-between"><div className={`${block} h-5 w-40`} /><div className={`${block} h-8 w-32`} /></div>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="space-y-2"><div className={`${block} aspect-square`} /><div className={`${block} h-4 w-3/4`} /><div className={`${block} h-4 w-1/3`} /></div>
        ))}
      </div>
    </Sample>
  )
}

/** B8b: the store page a popup opens over (dimmed by the popup's overlay, or faded). */
function PopupPageSample() {
  return (
    <div aria-hidden="true" data-testid="canvas-sample" className="pointer-events-none min-h-screen select-none bg-neutral-50 opacity-60">
      <div className="h-16 border-b border-neutral-200 bg-white" />
      <div className="mx-auto max-w-sf px-4 py-8">
        <div className={`${block} mb-6 h-56 w-full`} />
        <div className="mb-6 grid grid-cols-3 gap-4">{[0, 1, 2].map((i) => <div key={i} className={`${block} h-32`} />)}</div>
        <div className="space-y-2"><div className={`${block} h-4 w-2/3`} /><div className={`${block} h-4 w-1/2`} /></div>
      </div>
    </div>
  )
}

/* ----------------------------------------------------------------------------------------------
 * P1b: the product page around its zones — in the theme's product layout (gallery side,
 * thumbnails, details style), with the product the editor previews the zone on (a targeted
 * version: a matching product), else grey blocks
 * -------------------------------------------------------------------------------------------- */

type ProductSampleLayout = { gallery: 'left' | 'right'; thumbnails: 'bottom' | 'side'; details: 'tabs' | 'accordion' | 'stacked' }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The theme's `layout.product` (the Site styles draft before the bootstrap theme); unknown values = today's look. */
function productSampleLayout(draft: CanvasThemeSettings | null, theme: StorefrontTheme | undefined): ProductSampleLayout {
  const draftLayout: unknown = draft?.layout
  const themeLayout: unknown = theme?.layout
  const fromDraft = isRecord(draftLayout) ? draftLayout.product : undefined
  const fromTheme = isRecord(themeLayout) ? themeLayout.product : undefined
  const source = isRecord(fromDraft) ? fromDraft : isRecord(fromTheme) ? fromTheme : {}
  const pick = <T extends string>(value: unknown, options: readonly T[]): T => (options.includes(value as T) ? (value as T) : options[0]!)
  return {
    gallery: pick(source.gallery, ['left', 'right'] as const),
    thumbnails: pick(source.thumbnails, ['bottom', 'side'] as const),
    details: pick(source.details, ['tabs', 'accordion', 'stacked'] as const),
  }
}

type ProductSampleProps = { product: CanvasProduct | null; layout: ProductSampleLayout; currency: string | null }

function GallerySample({ product, layout }: Pick<ProductSampleProps, 'product' | 'layout'>) {
  const photo = product?.image_url ? (
    <img src={product.image_url} alt="" data-testid="canvas-product-image" className="aspect-square w-full rounded bg-white object-cover" />
  ) : (
    <div className={`${block} aspect-square w-full`} />
  )
  const thumbs = [0, 1, 2, 3].map((i) => <div key={i} className={`${block} size-12 shrink-0`} />)
  // Side thumbnails: a strip beside the photo from tablets up, under it on phones (as on the store).
  return layout.thumbnails === 'side' ? (
    <div className="flex flex-col-reverse gap-2 md:flex-row" data-thumbnails="side">
      <div className="flex gap-2 md:flex-col">{thumbs}</div>
      <div className="min-w-0 flex-1">{photo}</div>
    </div>
  ) : (
    <div className="flex flex-col gap-2" data-thumbnails="bottom">
      {photo}
      <div className="flex gap-2">{thumbs}</div>
    </div>
  )
}

/** Name, price and the delivery note line. */
function HeadSample({ product, currency }: Pick<ProductSampleProps, 'product' | 'currency'>) {
  return (
    <div className="space-y-3">
      {product ? (
        <p data-testid="canvas-product-name" className="text-2xl leading-tight font-extrabold text-neutral-800">
          {product.name}
        </p>
      ) : (
        <div className={`${block} h-7 w-3/4`} />
      )}
      {product?.price ? (
        <p data-testid="canvas-product-price" className="text-lg font-bold text-neutral-700">
          {formatPrice(product.price, currency)}
        </p>
      ) : (
        <div className={`${block} h-6 w-1/4`} />
      )}
      <div className={`${block} h-4 w-2/3`} />
    </div>
  )
}

/** Quantity, Add to cart and Buy now. */
function BuySample() {
  return (
    <div className="space-y-3 border-t border-neutral-200 pt-4">
      <div className="flex gap-3">
        <div className={`${block} h-11 w-28`} />
        <div className={`${block} h-11 flex-1`} />
      </div>
      <div className={`${block} h-11 w-full`} />
    </div>
  )
}

/** Description, specifications and reviews as tabs, an accordion or one after another. */
function DetailsSample({ details }: { details: ProductSampleLayout['details'] }) {
  if (details === 'accordion') {
    return (
      <div data-details="accordion" className="divide-y divide-neutral-200 rounded border border-neutral-200">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center justify-between p-3">
            <div className={`${block} h-4 w-40`} />
            <div className={`${block} size-4`} />
          </div>
        ))}
      </div>
    )
  }
  if (details === 'stacked') {
    return (
      <div data-details="stacked" className="space-y-5">
        {[0, 1].map((i) => (
          <div key={i} className="space-y-2">
            <div className={`${block} h-5 w-32`} />
            <div className={`${block} h-4 w-full`} />
            <div className={`${block} h-4 w-5/6`} />
          </div>
        ))}
      </div>
    )
  }
  return (
    <div data-details="tabs" className="space-y-3">
      <div className="flex gap-6 border-b border-neutral-200 pb-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className={`${block} h-5 w-24`} />
        ))}
      </div>
      <div className={`${block} h-4 w-full`} />
      <div className={`${block} h-4 w-5/6`} />
    </div>
  )
}

function RelatedRow() {
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="space-y-2">
          <div className={`${block} aspect-square`} />
          <div className={`${block} h-4 w-3/4`} />
          <div className={`${block} h-4 w-1/3`} />
        </div>
      ))}
    </div>
  )
}

const productLabel = (t: ReturnType<typeof useT>, product: CanvasProduct | null) => (product ? t('content.builder.canvas.productWith', { name: product.name }) : t('content.builder.canvas.product'))

/** The product's photos, summary and details; `related`: the related products row under them. */
function ProductSample({ product, layout, currency, related = false }: ProductSampleProps & { related?: boolean }) {
  const t = useT()
  return (
    <Sample label={productLabel(t, product)}>
      <div className="grid gap-6 md:grid-cols-2">
        <div className={layout.gallery === 'right' ? 'md:order-2' : undefined}>
          <GallerySample product={product} layout={layout} />
        </div>
        <div className="space-y-4">
          <HeadSample product={product} currency={currency} />
          <BuySample />
        </div>
      </div>
      <div className="mt-8">
        <DetailsSample details={layout.details} />
      </div>
      {related && (
        <div className="mt-8 space-y-3">
          <p className={sampleLabel}>{t('content.builder.canvas.relatedRecent')}</p>
          <RelatedRow />
        </div>
      )}
    </Sample>
  )
}

function RelatedSample() {
  const t = useT()
  return (
    <Sample label={t('content.builder.canvas.related')} testId="canvas-sample-after">
      <RelatedRow />
    </Sample>
  )
}

/**
 * `product.below_price`: the zone sits in the summary column, under the name, price and delivery
 * note and above Add to cart; the photos sit beside it (on the theme's side) and the details
 * below. Only the parts around the zone are faded.
 */
function SummaryColumnFrame({ product, layout, currency, children }: ProductSampleProps & { children: ReactNode }) {
  const t = useT()
  return (
    <div className="bg-neutral-50 py-8" data-canvas-part="product-summary">
      <div className="mx-auto max-w-sf px-4">
        <p aria-hidden="true" className={cn(faded, 'mb-4', sampleLabel)}>
          {productLabel(t, product)}
        </p>
        <div className="grid gap-6 rounded-sf-card bg-white p-4 md:grid-cols-2 md:p-6">
          <div aria-hidden="true" data-testid="canvas-sample-gallery" className={cn(faded, layout.gallery === 'right' && 'md:order-2')}>
            <GallerySample product={product} layout={layout} />
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <div aria-hidden="true" data-testid="canvas-sample" className={faded}>
              <HeadSample product={product} currency={currency} />
            </div>
            <div className="min-w-0" data-canvas-part="zone">
              {children}
            </div>
            <div aria-hidden="true" data-testid="canvas-sample-after" className={faded}>
              <BuySample />
            </div>
          </div>
        </div>
        <div aria-hidden="true" className={cn(faded, 'mt-8')}>
          <DetailsSample details={layout.details} />
        </div>
      </div>
    </div>
  )
}

/** Where the document sits: the sample before it, the sample after it. */
function surroundingSamples(surroundings: CanvasSurroundings, product: ProductSampleProps): { before: ReactNode; after: ReactNode } {
  switch (surroundings) {
    case 'header':
      return { before: null, after: <PageSample /> }
    case 'footer':
      return { before: <PageSample />, after: null }
    case 'zone:listing.top':
      return { before: null, after: <GridSample /> }
    case 'zone:listing.bottom':
      return { before: <GridSample />, after: null }
    case 'zone:product.after':
      // Full width after the details and tabs, before the related products.
      return { before: <ProductSample {...product} />, after: <RelatedSample /> }
    case 'zone:product.bottom':
      // P1b: the very end of the product page, after related and recently viewed products.
      return { before: <ProductSample {...product} related />, after: null }
    default:
      // `zone:product.below_price` draws its own frame around the zone (SummaryColumnFrame).
      return { before: null, after: null }
  }
}

function useThemeEffects(bootstrap: StorefrontBootstrap | null, dark: boolean) {
  const theme = bootstrap?.theme
  // D1: "Preview dark" adds the theme's dark colours and shows them; otherwise the light store, also
  // when the theme follows the device and the owner's device is dark (the canvas always says which).
  useLayoutEffect(() => (theme ? applyCssVars(document.documentElement, themeToCssVars(dark ? { ...theme, dark_mode: 'toggle' } : theme)) : undefined), [theme, dark])
  useLayoutEffect(() => {
    document.documentElement.setAttribute('data-sf-scheme', dark ? 'dark' : 'light')
    return () => document.documentElement.removeAttribute('data-sf-scheme')
  }, [dark])
  useLayoutEffect(() => (theme ? applyDataAttributes(document.documentElement, themeDataAttributes(theme)) : undefined), [theme])
}

/** U1: what the canvas hands to a `host`: the drawn draft, in the editor's language and light or dark. */
export type CanvasFrameView = { content: ReactNode; sections: readonly unknown[]; locale: Locale; dark: boolean }

type Props = {
  /** The editor window (tests pass their own). */
  parent?: Window
  origin?: string
  /**
   * U1: draws the draft inside an application page of the admin (features/app-designs/canvas)
   * instead of the store's page: no store theme, fonts or header and footer, and since that page
   * is a live one, keys never reach it.
   */
  host?: (view: CanvasFrameView) => ReactNode
}

export function CanvasApp({ parent = window.parent, origin = window.location.origin, host }: Props) {
  const [init, setInit] = useState<InitFrame | null>(null)
  const [frame, setFrame] = useState<RenderFrame | null>(null)
  const [themeDraft, setThemeDraft] = useState<CanvasThemeSettings | null>(null)
  // B10: the store's uploaded fonts the Site styles draft may name; the language the editor edits in.
  const [themeFonts, setThemeFonts] = useState<FontSource[] | undefined>(undefined)
  const [localeOverride, setLocaleOverride] = useState<Locale | null>(null)
  // B13: the toolbar's "Preview as" (null = show everything).
  const [previewAs, setPreviewAs] = useState<PreviewContext | null>(null)
  // B18: the toolbar's "Preview motion" (off until the editor says otherwise).
  const [previewMotion, setPreviewMotion] = useState(false)
  // D1: the View menu's "Preview dark" (off until the editor says otherwise).
  const [previewDark, setPreviewDark] = useState(false)
  // B19: a `preview-scroll` run (scroll effects on while it lasts, even with "Preview motion" off).
  const [scrollPreview, setScrollPreview] = useState(false)
  const stopScrollPreview = useRef<(() => void) | null>(null)
  // B14: the toolbar's sample for a store page template (live text and the main parts draw it).
  const [storePage, setStorePage] = useState<StorePageRuntime>(NO_SAMPLE)
  // B24b: the store's header and footer drawn dimmed around a page.
  const [chrome, setChrome] = useState<Chrome>(NO_CHROME)
  const pendingRects = useRef(false)
  // B22c: the Mobile preview's tap targets smaller than 44 × 44 px (reported with the rects).
  const [touch] = useState(createTouchTargets)
  const sectionsRef = useRef<readonly unknown[]>([])
  const queryClient = useQueryClient()

  const post = useCallback((message: CanvasMessage) => parent.postMessage(envelope(message), origin), [parent, origin])

  // B22c: scrolling moves things but never resizes them — the tap-target scan (all links and
  // buttons of the page) waits for a report that isn't a scroll (drawn frame, resize, load).
  const tapsDue = useRef(true)
  // R1: each item's ink relative to its box (null: nothing measurable), kept between scroll reports. R6: its words too.
  type Measured = { dx: number; dy: number; w: number; h: number } | null
  const inkCache = useRef(new Map<string, { ink: Measured; words: Measured }>())
  const reportRects = useCallback((event?: Event) => {
    if (event?.type !== 'scroll') tapsDue.current = true
    if (pendingRects.current) return
    pendingRects.current = true
    requestAnimationFrame(() => {
      pendingRects.current = false
      const taps = tapsDue.current
      tapsDue.current = false
      const nodes: Record<string, Rect> = {}
      const ink: Record<string, Rect> = {}
      const words: Record<string, Rect> = {}
      const items: Record<string, Record<string, Rect>> = {}
      for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-b]'))) {
        const id = el.dataset.b
        if (!id || Object.hasOwn(nodes, id)) continue
        // B9: a global section's inner nodes are not the document's (only the reference is). B24b: nor the dimmed header / footer.
        if (el.parentElement?.closest('[data-b-global]') || el.closest('[data-canvas-chrome]')) continue
        const r = el.getBoundingClientRect()
        nodes[id] = { x: r.x, y: r.y, w: r.width, h: r.height }
        // R1: only for items (no node inside); measured on a redraw, moved with the box on a scroll.
        if (!el.querySelector('[data-b]')) {
          if (taps || !inkCache.current.has(id)) {
            const relative = (m: Rect | null): Measured => m && { dx: m.x - r.x, dy: m.y - r.y, w: m.w, h: m.h }
            inkCache.current.set(id, { ink: relative(inkOf(el, r)), words: relative(wordsOf(el, r)) })
          }
          const rel = inkCache.current.get(id)
          const placed = (m: Measured): Rect | null => m && { x: r.x + m.dx, y: r.y + m.dy, w: m.w, h: m.h }
          const drawn = placed(rel?.ink ?? null)
          if (drawn) ink[id] = drawn
          const text = placed(rel?.words ?? null)
          if (text) words[id] = text
        }
      }
      // CB4: the checkout's fields (and the whole form's parts), for dropping an own input between them.
      for (const el of Array.from(document.querySelectorAll<HTMLElement>('.b-picks [data-builder-item]'))) {
        const owner = el.closest<HTMLElement>('[data-b]')?.dataset.b
        const r = el.getBoundingClientRect()
        if (owner && r.width > 0) (items[owner] ??= {})[el.dataset.builderItem!] = { x: r.x, y: r.y, w: r.width, h: r.height }
      }
      post({ type: 'rects', nodes, ink, words, ...(Object.keys(items).length > 0 ? { items } : {}), scrollY: window.scrollY, height: document.documentElement.scrollHeight, viewport: { w: window.innerWidth, h: window.innerHeight } })
      if (taps) touch.measure(document, post)
    })
  }, [post, touch])

  const initial = init?.bootstrap ?? null
  // The theme draft (Site styles) over the bootstrap theme: everything that reads the theme sees it.
  const bootstrap = useMemo(
    () => (initial && (themeDraft || themeFonts) ? { ...initial, theme: mergeThemeSettings(initial.theme, themeDraft ?? {}, themeFonts) } : initial),
    [initial, themeDraft, themeFonts],
  )
  const locale: Locale = localeOverride ?? parseLocale(init?.locale) ?? 'en'

  const sections = useMemo(() => (frame ? cleanSections(frame.sections) : []), [frame])
  // B19: the draft's reading progress bar. B22c: the same object until it changes (the page context stays).
  const scrollProgress = frame?.scroll_progress ?? null
  const draftDocument = useMemo<BuilderPage['document']>(() => ({ id: 'draft', key: 'canvas', title: '', version: null, source: 'draft', scroll_progress: scrollProgress }), [scrollProgress])
  const livePage = useMemo<BuilderPage | null>(
    () =>
      frame
        ? // B9: unavailable global references ride along in `sections` (BuilderPage types them as sections).
          {
            document: draftDocument,
            sections: sections as RenderSection[],
            media: frame.media ?? NO_MEDIA,
            data: frame.data ?? NO_DATA,
            // B12: drawn in the editor's device order (PageRenderer `device`).
            device_order: frame.device_order ?? null,
          }
        : null,
    [frame, sections, draftDocument],
  )
  // B10: texts edited in place, the format bar's links, pictures dropped from the desktop.
  const editor = useCanvasEditing({ post, sections, page: livePage, locale, selection: frame?.selection ?? null })
  const editorRef = useRef(editor)
  useLayoutEffect(() => {
    editorRef.current = editor
  })
  // While a text is edited the page stays as it was drawn (the outlines still follow the editor).
  const page = editor.frozenPage ?? livePage

  // Messages from the editor.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const message = readParentMessage(event, origin, parent)
      if (!message) return
      const editing = editorRef.current
      if (message.type === 'init') {
        // Anything that reads the bootstrap from the cache finds the editor's copy.
        queryClient.setQueryData(storefrontKeys.bootstrapFor(null), message.bootstrap)
        const requested = parseLocale(message.locale)
        if (requested) queryClient.setQueryData(storefrontKeys.bootstrapFor(requested), message.bootstrap)
        setInit(message)
      } else if (message.type === 'render') {
        // B10: a committed text hands its element back to React just before the new value is drawn.
        // B22c: what didn't change keeps the last frame's objects (only changed sections draw again).
        const next = (previous: RenderFrame | null) => stableFrame(previous, message)
        if (!editing.beforeRender(() => setFrame(next))) setFrame(next)
      } else if (message.type === 'theme') {
        setThemeDraft(message.settings)
        if (Array.isArray(message.fonts)) setThemeFonts(message.fonts)
      } else if (message.type === 'scroll-to') {
        if (!NODE_ID.test(message.id)) return
        const el = document.querySelector(`[data-b="${message.id}"]`)
        if (!el) return
        const r = el.getBoundingClientRect()
        if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView({ block: r.height > window.innerHeight ? 'start' : 'center' })
      } else if (message.type === 'scroll-by' && Number.isFinite(message.dy)) window.scrollBy(0, Math.max(-200, Math.min(200, message.dy)))
      else if (message.type === 'play-motion') {
        // B18: `page` ignores the id (every entrance top to bottom); `section` plays the id's section.
        const scope = message.scope === 'section' || message.scope === 'page' ? message.scope : 'node'
        if (scope !== 'page' && (typeof message.id !== 'string' || !NODE_ID.test(message.id))) return
        // B9: the node's whole motion (entrance, staggered children, loop) as the last frame describes it.
        playMotionScope(document, motionTargets(sectionsRef.current), typeof message.id === 'string' ? message.id : '', scope)
      } else if (message.type === 'preview-motion') setPreviewMotion(message.on === true)
      else if (message.type === 'preview-dark') setPreviewDark(message.on === true)
      else if (message.type === 'preview-scroll') {
        if (typeof message.id !== 'string' || !NODE_ID.test(message.id) || !motionAllowed()) return
        stopScrollPreview.current?.()
        setScrollPreview(true)
        // One frame for the scroll forms (sticky story, pinned gallery) to be drawn, then the run.
        requestAnimationFrame(() => {
          const node = document.querySelector<HTMLElement>(`[data-b="${message.id}"]`)
          if (!node) {
            setScrollPreview(false)
            return
          }
          stopScrollPreview.current = runScrollPreview(node, () => {
            stopScrollPreview.current = null
            setScrollPreview(false)
          })
        })
      }
      else if (message.type === 'edit-text') {
        if (typeof message.id === 'string' && NODE_ID.test(message.id)) editing.startEdit(message.id, typeof message.field === 'string' ? message.field : undefined)
      } else if (message.type === 'end-text-edit') editing.finish(message.commit === true ? 'commit' : 'cancel')
      else if (message.type === 'text-edit-link-result') editing.answerLink(typeof message.url === 'string' ? message.url : null)
      else if (message.type === 'set-locale') {
        const next = parseLocale(message.locale)
        if (!next) return
        editing.finish('cancel')
        setInit((current) => {
          if (current) queryClient.setQueryData(storefrontKeys.bootstrapFor(next), current.bootstrap)
          return current
        })
        setLocaleOverride(next)
      } else if (message.type === 'preview-as') setPreviewAs(typeof message.context === 'object' && message.context !== null ? message.context : null)
      else if (message.type === 'page-context') setStorePage({ context: readPageContext(message.context), sample: readSample(message.sample), canvas: true })
      else if (message.type === 'touch-targets') {
        touch.setOn(message.on === true)
        reportRects()
      } else if (message.type === 'chrome') {
        setChrome({ header: chromePage(message.header), footer: chromePage(message.footer) })
      }
    }
    window.addEventListener('message', onMessage)
    post({ type: 'ready' })
    return () => window.removeEventListener('message', onMessage)
  }, [origin, parent, post, queryClient, touch, reportRects])

  const hosted = host !== undefined
  // Display only: pointer input selects, links and forms do nothing, editor shortcuts go to the editor.
  // B10: except inside the text being edited and its format bar.
  useEffect(() => {
    let hovered: string | null = null
    // B9: anything inside a global section selects the reference (its nodes are edited in the global itself).
    // B24b: nothing in the dimmed header / footer is the page's.
    const idAt = (target: EventTarget | null) =>
      target instanceof Element && !target.closest('[data-canvas-chrome]') ? ((target.closest<HTMLElement>('[data-b-global]') ?? target.closest<HTMLElement>('[data-b]'))?.dataset.b ?? null) : null
    const swallow = (event: Event) => {
      if (isEditUi(event.target)) return
      event.preventDefault()
      event.stopPropagation()
    }
    const onClick = (event: MouseEvent) => {
      if (isEditUi(event.target)) return
      swallow(event)
      // B24b: the dimmed header / footer does nothing but its "Edit header" / "Edit footer" chip.
      const chrome = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-canvas-chrome]') : null
      if (chrome) {
        const chip = (event.target as Element).closest<HTMLElement>('[data-canvas-chip]')?.dataset.canvasChip
        if (event.type === 'click' && (chip === 'header' || chip === 'footer')) post({ type: 'open-part', part: chip })
        return
      }
      // B12: the modifiers select several nodes (the swallowed mousedown keeps Shift from selecting text).
      // U6: a switch in a form tells the form of its saved value by a "click" of its own, no mouse event: nobody clicked.
      if (event.type === 'click' && event instanceof MouseEvent) {
        const id = idAt(event.target)
        // B19: the story step / gallery item clicked inside the node.
        const item = itemAt(event.target, id, event)
        post({ type: 'click', id, ctrl: event.ctrlKey, shift: event.shiftKey, meta: event.metaKey, ...(item ? { item } : {}) })
        // R24: "Choose a picture" in an empty Image opens the picker, as a double-click does.
        if (id && (event.target as Element).closest?.('[data-b-choose-image]')) post({ type: 'image-replace', id, target: 'image' })
      }
    }
    // PB3: a right-click on a node opens the editor's actions menu for it (the browser's own menu
    // stays only in the text being edited, for spelling suggestions).
    const onContextMenu = (event: MouseEvent) => {
      if (isEditUi(event.target)) return
      swallow(event)
      const id = idAt(event.target)
      if (id) post({ type: 'context-menu', id, x: event.clientX, y: event.clientY })
    }
    const onDoubleClick = (event: MouseEvent) => {
      if (isEditUi(event.target)) return
      swallow(event)
      if (event.target instanceof Element && event.target.closest('[data-canvas-chrome]')) return
      editorRef.current.onDoubleClick(event)
    }
    const onOver = (event: MouseEvent) => {
      const id = idAt(event.target)
      if (id === hovered) return
      hovered = id
      post({ type: 'hover', id })
    }
    const onLeave = () => {
      if (hovered === null) return
      hovered = null
      post({ type: 'hover', id: null })
    }
    const onKey = (event: KeyboardEvent) => {
      // Keys typed into the text being edited stay there (Delete, Ctrl+Z …).
      if (editorRef.current.isEditing()) return
      // U1: the application page around the draft has keys of its own (menus, search, shortcuts): it gets none but Tab.
      if (hosted && event.key !== 'Tab') {
        event.stopPropagation()
        if (!event.ctrlKey && !event.metaKey && !event.altKey) event.preventDefault()
      }
      // B24b: Enter / Space press the focused "Edit header" chip.
      if ((event.key === 'Enter' || event.key === ' ') && event.target instanceof Element && event.target.closest('[data-canvas-chip]')) return
      if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        if (editorRef.current.onEnter()) event.preventDefault()
        return
      }
      if (!isEditorShortcut(event)) return
      event.preventDefault()
      post({ type: 'key', key: event.key, ctrl: event.ctrlKey, shift: event.shiftKey, meta: event.metaKey, alt: event.altKey })
    }
    const options = { capture: true }
    document.addEventListener('click', onClick, options)
    document.addEventListener('auxclick', onClick, options)
    document.addEventListener('dblclick', onDoubleClick, options)
    document.addEventListener('contextmenu', onContextMenu, options)
    document.addEventListener('pointerdown', swallow, options)
    document.addEventListener('mousedown', swallow, options)
    document.addEventListener('submit', swallow, options)
    document.addEventListener('dragstart', swallow, options)
    document.addEventListener('mouseover', onOver, options)
    document.documentElement.addEventListener('mouseleave', onLeave)
    document.addEventListener('keydown', onKey, options)
    window.addEventListener('scroll', reportRects, { passive: true })
    window.addEventListener('resize', reportRects)
    // Images change the layout as they load.
    document.addEventListener('load', reportRects, options)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => reportRects())
    observer?.observe(document.body)
    return () => {
      document.removeEventListener('click', onClick, options)
      document.removeEventListener('auxclick', onClick, options)
      document.removeEventListener('dblclick', onDoubleClick, options)
      document.removeEventListener('contextmenu', onContextMenu, options)
      document.removeEventListener('pointerdown', swallow, options)
      document.removeEventListener('mousedown', swallow, options)
      document.removeEventListener('submit', swallow, options)
      document.removeEventListener('dragstart', swallow, options)
      document.removeEventListener('mouseover', onOver, options)
      document.documentElement.removeEventListener('mouseleave', onLeave)
      document.removeEventListener('keydown', onKey, options)
      window.removeEventListener('scroll', reportRects)
      window.removeEventListener('resize', reportRects)
      document.removeEventListener('load', reportRects, options)
      observer?.disconnect()
    }
  }, [post, reportRects, hosted])

  useThemeEffects(hosted ? null : bootstrap, previewDark)
  // B10: only the fonts the (draft) theme uses.
  useThemeFonts(hosted ? null : (bootstrap?.theme ?? null), locale)
  useLayoutEffect(() => {
    document.documentElement.lang = locale
    setLocaleRuntime({ lang: locale, banglaDigits: locale === 'bn' && bootstrap?.store.bangla_digits === true })
  }, [locale, bootstrap])
  useLayoutEffect(() => {
    if (frame?.device) document.documentElement.dataset.device = frame.device
  }, [frame?.device])

  const loaded = useDictionary(locale)
  const localeValue = useMemo(
    () =>
      loaded && bootstrap
        ? buildLocaleValue({
            locale: loaded.locale,
            dictionary: loaded.dictionary,
            locales: [loaded.locale],
            defaultLocale: loaded.locale,
            banglaDigits: loaded.locale === 'bn' && bootstrap.store.bangla_digits === true,
            setLocale: noop,
          })
        : null,
    [loaded, bootstrap],
  )

  useLayoutEffect(() => {
    sectionsRef.current = sections
  }, [sections])
  const pendingIds = frame?.pending
  const pending = useMemo(() => new Set(pendingIds ?? []), [pendingIds])
  const surroundings: CanvasSurroundings = frame?.surroundings && CANVAS_SURROUNDINGS.includes(frame.surroundings) ? frame.surroundings : 'page'
  // P1b: product page zones show the product they are previewed with, in the theme's product layout.
  const productSample = useMemo<ProductSampleProps>(
    () => ({ product: readCanvasProduct(frame?.product), layout: productSampleLayout(themeDraft, initial?.theme), currency: initial?.store.currency ?? null }),
    [frame?.product, themeDraft, initial],
  )
  const samples = useMemo(() => surroundingSamples(surroundings, productSample), [surroundings, productSample])
  const placeholder = useCallback(
    (element: RenderElement) => (pending.has(element.id) ? <Skeleton element={element} /> : element.type === 'image' ? <ChooseImageHint /> : null),
    [pending],
  )
  const popupSettings = useMemo(() => (surroundings === 'popup' ? normalizeStorePopupSettings(frame?.popup) : null), [surroundings, frame?.popup])

  // B13: which drawn nodes carry audience rules and which the previewed shopper would not see.
  const verdicts = useMemo(() => audienceVerdicts(page?.sections ?? [], previewAs), [page, previewAs])
  useLayoutEffect(() => {
    const ruled = new Set(verdicts.ruled)
    const hidden = new Set(verdicts.hidden)
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-b]'))) {
      const id = el.dataset.b ?? ''
      el.toggleAttribute('data-b-audience', ruled.has(id))
      el.toggleAttribute('data-b-audience-out', hidden.has(id))
    }
  })

  // Report positions after every drawn frame.
  useLayoutEffect(() => {
    if (page) reportRects()
  }, [page, reportRects, localeValue, chrome])

  if (!bootstrap || !localeValue || !page) {
    return (
      <div role="status" className="grid min-h-screen place-items-center">
        <span className="size-10 animate-spin rounded-full border-4 border-neutral-200 border-t-neutral-500" aria-hidden />
        <span className="sr-only">Loading the canvas</span>
      </div>
    )
  }

  // B12: the editor's device picks the section / element order (the canvas iframe's width may lag a device switch).
  const device: Device = frame?.device === 'tablet' || frame?.device === 'mobile' ? frame.device : 'desktop'
  const emptyText = typeof frame?.emptyText === 'string' && frame.emptyText ? frame.emptyText : localeValue.t('content.builder.canvas.empty')
  // The document being edited (not named `document`: the effects above use the global one).
  const drawn =
    page.sections.length === 0 ? (
      <div data-testid="canvas-empty" data-b-empty-page="" className={`grid place-items-center p-8 text-center text-neutral-500 ${surroundings === 'page' ? 'min-h-[60vh]' : 'min-h-40 border-y border-dashed border-neutral-300'}`}>
        <p className="max-w-sm text-sm">{emptyText}</p>
      </div>
    ) : surroundings === 'header' ? (
      <header data-canvas-part="header" className="relative">
        {/* B22a: the Phone preview draws the header in its phone layout, as phones show it. */}
        {device === 'mobile' ? <PhoneHeader page={page} placeholder={placeholder} testId="builder-page" /> : <PageRenderer page={page} placeholder={placeholder} device={device} />}
      </header>
    ) : surroundings === 'footer' ? (
      <footer data-canvas-part="footer">
        <PageRenderer page={page} placeholder={placeholder} device={device} />
      </footer>
    ) : (
      // B22b: a product layout draws its product blocks with the product it is previewed with.
      <CanvasProductScope slug={readPreviewProduct(frame?.previewProduct)} locale={locale}>
        <PageRenderer page={page} placeholder={placeholder} device={device} />
      </CanvasProductScope>
    )

  return (
    <LocaleContext value={localeValue}>
      <BootstrapContext value={bootstrap}>
        <NoticeProvider>
         {/* B18: calm while editing; loops, dividers and text effects run while "Preview motion" is on. */}
         <MotionModeCtx value={previewMotion || scrollPreview ? 'canvas-preview' : 'canvas'}>
         <StorePageCtx value={storePage}>
          <style data-testid="canvas-editor-css">{EDITOR_CSS}</style>
          <style data-testid="canvas-empty-column">{emptyColumnCss(localeValue.t('content.builder.canvas.emptyColumn'))}</style>
          <style data-testid="canvas-outlines">{outlineCss(frame, editor.dropTarget)}</style>
          <style data-testid="canvas-audience">{audienceCss(verdicts.hidden)}</style>
          <main id="main" className="min-h-screen" data-surroundings={surroundings}>
            {surroundings === 'header' && device === 'mobile' && page.sections.length > 0 && (
              <p role="note" data-testid="canvas-phone-note" className="border-b border-sky-200 bg-sky-50 px-4 py-2 text-center text-xs text-sky-900">
                {hasPhoneSettings(page) ? localeValue.t('content.builder.canvas.phoneHeaderOwn') : localeValue.t('content.builder.canvas.phoneHeader')}
              </p>
            )}
            {surroundings === 'page' && chrome.header && <StoreChrome part="header" page={chrome.header} device={device} />}
            {samples.before}
            {popupSettings ? (
              // B8b: the popup in its layout over a faded store page; nothing runs (no trigger, close or submit).
              <div className="relative min-h-screen" data-canvas-part="popup">
                <PopupPageSample />
                <PopupFrame id="canvas" settings={popupSettings} page={page} mode="canvas" device={device} />
                {page.sections.length === 0 && (
                  <p data-testid="canvas-empty" data-b-empty-page="" className="absolute inset-x-0 top-4 z-[70] mx-auto max-w-sm rounded bg-white/90 p-3 text-center text-sm text-neutral-600 shadow">
                    {emptyText}
                  </p>
                )}
              </div>
            ) : surroundings === 'zone:product.below_price' ? (
              // P1b: in the summary column, between the price and Add to cart.
              <SummaryColumnFrame {...productSample}>{drawn}</SummaryColumnFrame>
            ) : host ? (
              host({ content: drawn, sections: page.sections, locale, dark: previewDark })
            ) : (
              drawn
            )}
            {samples.after}
            {surroundings === 'page' && chrome.footer && <StoreChrome part="footer" page={chrome.footer} device={device} />}
          </main>
          {editor.editing?.kind === 'html' &&
            createPortal(<FormatBar target={editor.editing.element} onCommand={editor.format} onLink={editor.requestLink} />, document.body)}
         </StorePageCtx>
         </MotionModeCtx>
        </NoticeProvider>
      </BootstrapContext>
    </LocaleContext>
  )
}
