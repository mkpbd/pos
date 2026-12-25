import { Component, createContext, lazy, Suspense, use, useCallback, useLayoutEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PageHeadCtx } from '@/components/common/page-head'
import { PagePlacesCtx, type PagePlaces, type PartPlace } from '@/components/common/page-part-context'
import { LoadingState } from '@/components/common/state-views'
import { useI18n } from '@/i18n/use-i18n'
import { AppPartsCtx } from '@/storefront/builder/app/app-parts'
import type { BuilderPage, RenderElement } from '@/storefront/builder/types'
import { useAppDesignQuery } from './api'
import { needsOf, wholePart, type AppPageDefinition, type AppPartDefinition } from './define-page'
import { designedView, partOf } from './part-view'
import { usePublishedVersion } from './published-version'

/*
 * U1, U4: an application page that is drawn by a design of the page builder. The page keeps its
 * data, permissions, actions and dialogs, and runs once, as ever; its parts
 * (components/common/page-part.tsx) are put into the places the design has for them:
 *
 * - by the published design, with the words, styles and extra content it adds;
 * - on the editor's canvas, by the draft (AppCanvasCtx, ./canvas).
 *
 * What stands in no part (dialogs, a notice nobody marked) stays below the design, so nothing of
 * the page is ever lost. A design can also hold the page as a whole (U2), then its marks do nothing.
 *
 * Whatever goes wrong with a design (it cannot be loaded or drawn, or it lacks a part the page
 * cannot do without), the page is drawn in its usual way. `?original=1` asks for that.
 */

/** The draft on the editor's canvas: the page it is for, and what the canvas draws in its place. */
export const AppCanvasCtx = createContext<{ page: string; content: ReactNode } | null>(null)

const DesignedPage = lazy(() => import('./designed-page'))

/** `children`: the page as it was built. */
export function AppPage({ page, children }: { page: AppPageDefinition; children: ReactNode }) {
  const canvas = use(AppCanvasCtx)
  const version = usePublishedVersion(page.id)
  if (canvas?.page === page.id) {
    return (
      <PlacedPage page={page} design={canvas.content} canvas>
        {children}
      </PlacedPage>
    )
  }
  if (version === undefined) return children
  return (
    <PublishedDesign page={page} version={version}>
      {children}
    </PublishedDesign>
  )
}

type Places = ReadonlyMap<string, PartPlace>
type Put = (id: string, place: PartPlace | null) => void

/** The page inside a drawn design: each part goes where the design has its element. */
function PlacedPage({ page, design, canvas = false, children }: { page: AppPageDefinition; design: ReactNode; canvas?: boolean; children: ReactNode }) {
  const [places, setPlaces] = useState<Places>(() => new Map())
  const put = useCallback<Put>((id, place) => {
    setPlaces((now) => {
      const next = new Map(now)
      if (place) next.set(id, place)
      else next.delete(id)
      return next
    })
  }, [])
  const draw = useCallback(
    ({ props }: RenderElement) => {
      const { part, fields } = props as { part?: unknown; fields?: unknown }
      const id = partOf(page, part)
      return id === null ? null : <Place key={id} id={id} part={page.parts[id]!} fields={fields} canvas={canvas} put={put} />
    },
    [page, canvas, put],
  )
  const whole = places.get(wholePart(page) ?? '')
  const parts = useMemo<PagePlaces>(() => ({ canvas, knows: (id) => Object.hasOwn(page.parts, id), at: (id) => places.get(id) }), [page, canvas, places])

  return (
    <>
      <AppPartsCtx value={draw}>{design}</AppPartsCtx>
      {/* Once its places are there, so the page finds everything it draws from the start. */}
      {whole
        ? createPortal(<PageHeadCtx value={whole.view.head}>{children}</PageHeadCtx>, whole.element)
        : places.size > 0 && (
            <div className="app-design-rest">
              <PagePlacesCtx value={parts}>{children}</PagePlacesCtx>
            </div>
          )}
    </>
  )
}

/** The place of a part in the design. */
function Place({ id, part, fields, canvas, put }: { id: string; part: AppPartDefinition; fields: unknown; canvas: boolean; put: Put }) {
  const { t } = useI18n()
  const place = useRef<HTMLDivElement>(null)
  const view = useMemo(() => designedView(part, fields, canvas), [part, fields, canvas])
  useLayoutEffect(() => {
    put(id, { element: place.current!, view })
    return () => put(id, null)
  }, [id, view, put])
  return (
    <>
      <div ref={place} {...(!part.whole && { className: 'b-app-place', style: { gap: 16 + (part.gap ?? 0) } })} />
      {/* A part with nothing to show right now can still be found and moved on the canvas (app-design.css). */}
      {canvas && <p className="b-app-nothing">{t('appDesigns.canvas.nothingNow', { part: t(part.label) })}</p>}
    </>
  )
}

/** Whether the design holds the page as a whole, or every part it cannot do without. */
export function isComplete(page: AppPageDefinition, design: BuilderPage): boolean {
  const drawn = new Set<string>()
  const visit = (node: unknown) => {
    if (typeof node !== 'object' || node === null) return
    const { type, props, columns, elements } = node as { type?: unknown; props?: { part?: unknown }; columns?: unknown; elements?: unknown }
    const id = type === 'app_part' ? partOf(page, props?.part) : null
    if (id !== null) drawn.add(id)
    for (const list of [columns, elements]) if (Array.isArray(list)) list.forEach(visit)
  }
  if (Array.isArray(design.sections)) design.sections.forEach(visit)
  return needsOf(page, (id) => drawn.has(id)).every((id) => drawn.has(id))
}

function PublishedDesign({ page, version, children }: { page: AppPageDefinition; version: number; children: ReactNode }) {
  const { locale } = useI18n()
  const { data, isError } = useAppDesignQuery(page.id, version, locale)
  if (isError || (data && !isComplete(page, data))) return children
  if (!data) return <LoadingState rows={5} />

  return (
    <DesignBoundary design={data} page={page.id} fallback={children}>
      <Suspense fallback={<LoadingState rows={5} />}>
        <PlacedPage page={page} design={<DesignedPage design={data} locale={locale} />}>
          {children}
        </PlacedPage>
      </Suspense>
    </DesignBoundary>
  )
}

type BoundaryProps = { page: string; design: BuilderPage; fallback: ReactNode; children: ReactNode }

/**
 * A design that cannot be drawn never takes the page down with it. The one of another language
 * gets its own try; the page keeps its place then, with everything typed in it.
 */
class DesignBoundary extends Component<BoundaryProps, { failed: boolean; design: BuilderPage }> {
  override state = { failed: false, design: this.props.design }

  static getDerivedStateFromProps({ design }: BoundaryProps, state: { design: BuilderPage }) {
    return state.design === design ? null : { failed: false, design }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(`The design of "${this.props.page}" could not be drawn; the original page is shown.`, error, info.componentStack)
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
