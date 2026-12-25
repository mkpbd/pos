import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { SectionItem } from '../sections/section-renderer'
import type { SectionPreviewState, StoreSection } from '../types'
import { AppPartContent } from './app/app-part'
import { LiveAudienceProvider } from './audience/audience-runtime'
import { planArms, readExperiments, rememberReportedArms, sectionInArm } from './audience/experiments'
import { audienceKinds } from './audience/nodes'
import { B4ElementContent } from './elements'
import { B14ElementContent } from './elements/b14'
import { isB14Type } from './elements/b14-types'
import { B17ElementContent } from './elements/b17'
import { isB17Type } from './elements/b17-types'
import { B19ElementContent } from './elements/b19'
import { isB19Type } from './elements/b19-types'
import { B20ElementContent } from './elements/b20'
import { isB20Type } from './elements/b20-types'
import { isB4Type } from './elements/b4-types'
import { B6ElementContent } from './elements/b6'
import { isB6Type } from './elements/b6-types'
import { B8aElementContent } from './elements/b8a'
import { isB8aType } from './elements/b8a-types'
import { CheckoutPartContent } from './elements/checkout'
import { FormElement } from './elements/form'
import { CartPartContent } from './elements/cart'
import { ListingPartContent } from './elements/listing'
import { PagePartContent } from './elements/page-parts'
import { OrderPartContent } from './elements/order'
import { OrderFormElement } from './elements/order-form'
import { ProductElementContent } from './elements/product'
import { isProductElementType } from './elements/product-types'
import { isWrappedSectionType } from './node-types'
import { ElementNode, PageFrame, type ElementKit, type PageFrameProps } from './page-frame'
import { PreviewMark } from './preview-mark'
import { BoxedFieldsCtx, usePage, type BoxedField } from './render-context'
import { useKenBurns } from './scroll-link'
import { boxedFields, isCheckoutPartType } from './templates/checkout-parts'
import { isCartPartType } from './templates/cart-parts'
import { isListingPartType } from './templates/listing-parts'
import { isPagePartType } from './templates/page-parts'
import { isOrderPartType } from './templates/order-parts'
import type { Device, NodeState, RenderColumn, RenderElement, RenderPageSection } from './types'
import { useViewportDevice } from './use-viewport-device'
import { normalizeCardHover } from './validate'
import { trackingRefused } from '../insights/privacy'
import { usePageInsights } from '../insights/use-page-insights'

/*
 * A builder page of the store, and of the editor's canvas: the frame (./page-frame.tsx) with every
 * element, audiences, A/B tests and Insights. Wrapped homepage sections render through the
 * homepage's own components (SectionItem) with their resolved data — no second implementation.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const SECTION_STATES: Record<NodeState, SectionPreviewState> = { hidden: 'disabled', scheduled: 'scheduled', expired: 'expired', empty: 'empty' }

/** The section's own preview state, in the homepage's terms (a builder `hidden` is the homepage's `disabled`); `live` = none. */
function sectionState(value: unknown): SectionPreviewState | undefined {
  if (value === 'hidden') return 'disabled'
  return value === 'disabled' || value === 'scheduled' || value === 'expired' || value === 'empty' ? value : undefined
}

function WrappedSection({ element, state }: { element: RenderElement; state: NodeState | null }) {
  const { page, draft, placeholder } = usePage()
  // B19: the hero slider's slow zoom (Ken Burns).
  const kenBurns = useKenBurns(element.type, element.props)
  const entry = Object.hasOwn(page.data ?? {}, element.id) ? page.data[element.id] : undefined
  const data = entry && 'type' in entry && entry.type === element.type ? (entry as StoreSection) : undefined

  if (!data) {
    // The editor canvas draws its own placeholder (a skeleton while the data loads).
    const custom = draft && placeholder ? placeholder(element) : null
    if (custom) return <>{custom}</>
    // Nothing resolved (no data): visitors see nothing; a draft preview keeps a marked placeholder.
    return draft ? (
      <PreviewMark state={state ?? 'empty'}>
        <div data-b={element.id} className="h-24" aria-hidden />
      </PreviewMark>
    ) : null
  }

  // In a draft the element's own state (hidden, scheduled, …) marks the section; published pages carry none.
  const section: StoreSection = { ...data, state: draft ? (sectionState(data.state) ?? (state ? SECTION_STATES[state] : undefined)) : undefined }
  return (
    <div data-b={element.id} className="b-section-el" data-b-card-hover={normalizeCardHover(element.type, (element.props as { card_hover?: unknown } | undefined)?.card_hover)} {...kenBurns}>
      <SectionItem section={section} testId="builder-section" />
    </div>
  )
}

function StoreElement({ element }: { element: RenderElement }): ReactNode {
  switch (element.type) {
    case 'form':
      return <FormElement element={element} />
    case 'order_form':
      return <OrderFormElement element={element} />
    // U1: a block of an application page (its design only).
    case 'app_part':
      return <AppPartContent element={element} />
    default:
      if (isB4Type(element.type)) return <B4ElementContent element={element} />
      if (isB6Type(element.type)) return <B6ElementContent element={element} />
      if (isB8aType(element.type)) return <B8aElementContent element={element} />
      if (isB17Type(element.type)) return <B17ElementContent element={element} />
      if (isB14Type(element.type)) return <B14ElementContent element={element} />
      if (isB19Type(element.type)) return <B19ElementContent element={element} />
      if (isB20Type(element.type)) return <B20ElementContent element={element} />
      // B22b: the product page's own blocks (product layouts).
      if (isProductElementType(element.type)) return <ProductElementContent element={element} />
      // CB1: the checkout's own parts (the checkout's template).
      if (isCheckoutPartType(element.type)) return <CheckoutPartContent element={element} />
      // OP1: the order page's own parts (the order template).
      if (isOrderPartType(element.type)) return <OrderPartContent element={element} />
      // CP1: the cart page's own parts (the cart template).
      if (isCartPartType(element.type)) return <CartPartContent element={element} />
      // LP1: a listing page's own parts (the shop, category, brand and search templates).
      if (isListingPartType(element.type)) return <ListingPartContent element={element} />
      // PP1: the blog post page's and the "page not found" page's own parts.
      if (isPagePartType(element.type)) return <PagePartContent element={element} />
      // A type this build does not know yet (newer API): skip it rather than break the page.
      return null
  }
}

const STORE_KIT: ElementKit = {
  element: (element) => <StoreElement element={element} />,
  whole: (element, state) => (isWrappedSectionType(element.type) ? <WrappedSection element={element} state={state} /> : undefined),
}

const NO_BOXED: ReadonlyMap<string, readonly BoxedField[]> = new Map()

/** CB4: the page's own checkout inputs that stand in a checkout part's box, ready for that part to place. */
function boxedNodes(sections: readonly RenderPageSection[]): typeof NO_BOXED {
  const boxed = boxedFields<RenderElement>(sections as readonly { columns?: RenderColumn[] }[])
  if (boxed.size === 0) return NO_BOXED
  return new Map([...boxed].map(([part, fields]) => [part, fields.map((field) => ({ id: field.id, place: String((field.props as { place?: unknown }).place), node: <ElementNode key={field.id} element={field} nested={false} /> }))]))
}

/**
 * A page of the store. `placeholder` (draft only, the editor canvas): drawn instead of a wrapped
 * section that has no data yet; null falls back to the default marked placeholder.
 */
export function PageRenderer({
  page,
  device: forcedDevice,
  insights = false,
  ...frame
}: PageFrameProps & {
  /**
   * B12: the device whose section / element order is drawn. The editor canvas passes the editor's
   * device; elsewhere it follows the viewport (tablet / mobile breakpoints; desktop = base order
   * until matchMedia answers).
   */
  device?: Device
  /**
   * B15: count this page view for the store's Insights (published store pages only: the front page,
   * landing and CMS pages pass it; never a draft, a staff preview or the canvas — the collector
   * checks again, and honours Do Not Track / Global Privacy Control).
   */
  insights?: boolean
}) {
  const draft = page.document?.source === 'draft'
  const rootRef = useRef<HTMLDivElement>(null)
  // B13: the editor canvas draws every section it is sent (the editor picks the A/B arm, "Preview as" only fades).
  const canvas = page.document?.key === 'canvas'
  const experiments = useMemo(() => (canvas ? [] : readExperiments(page.experiments)), [canvas, page.experiments])
  // B13: one arm per A/B test — the visitor's sticky arm of a running test on a published page; drafts and staff previews the default arm.
  const publishedId = !draft && typeof page.document?.id === 'string' && UUID.test(page.document.id) ? page.document.id : null
  const arms = useMemo(() => planArms(publishedId, experiments, { refused: trackingRefused() }), [publishedId, experiments])
  // B9: draft payloads may hold unavailable global section references besides sections.
  const sections = useMemo<RenderPageSection[]>(
    () => (Array.isArray(page.sections) ? (experiments.length > 0 ? page.sections.filter((section) => sectionInArm(section, arms.shown)) : page.sections) : []),
    [page.sections, experiments, arms],
  )
  const reportedKey = JSON.stringify(arms.reported)
  useEffect(() => {
    if (publishedId) rememberReportedArms(publishedId, JSON.parse(reportedKey))
  }, [publishedId, reportedKey])
  const kinds = useMemo(() => (canvas ? new Set<never>() : audienceKinds(sections)), [canvas, sections])
  const viewportDevice = useViewportDevice()
  const device = forcedDevice ?? viewportDevice
  const boxed = useMemo(() => boxedNodes(sections), [sections])
  usePageInsights(rootRef, page, device, insights && !draft, undefined, arms.reported)

  const drawn = (
    <BoxedFieldsCtx value={boxed}>
      <PageFrame {...frame} kit={STORE_KIT} page={page} sections={sections} device={device} rootRef={rootRef} />
    </BoxedFieldsCtx>
  )
  if (kinds.size === 0) return drawn
  return (
    <LiveAudienceProvider kinds={kinds} device={device} timezone={typeof page.timezone === 'string' ? page.timezone : null} campaigns={page.audience_campaigns ?? null}>
      {drawn}
    </LiveAudienceProvider>
  )
}
