import { Component, createContext, Suspense, use, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PageHeadCtx } from '@/components/common/page-head'
import { PagePlacesCtx, type PagePlaces, type PartPlace } from '@/components/common/page-part-context'
import { LoadingState } from '@/components/common/state-views'
import { useI18n } from '@/i18n/use-i18n'
import { AppPartsCtx } from '@/storefront/builder/app/app-parts'
import type { BuilderPage, RenderElement, Visibility } from '@/storefront/builder/types'
import { useViewportDevice } from '@/storefront/builder/use-viewport-device'
import { useAppDesignQuery } from './api'
import { needsOf, wholePart, type AppPageDefinition, type AppPartDefinition } from './define-page'
import { designedPage } from './designed-page-loader'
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

/**
 * U5b: a window (a dialog, a sheet) drawn by its design, as a page is. `version`: the published one
 * it was opened with (./window-frame.tsx); `waiting`: in its place until the design is there.
 */
export function AppWindow({ page, version, waiting, children }: { page: AppPageDefinition; version: number | undefined; waiting?: ReactNode; children: ReactNode }) {
  const canvas = use(AppCanvasCtx)
  if (canvas?.page === page.id) {
    return (
      <PlacedPage page={page} design={canvas.content} canvas>
        {children}
      </PlacedPage>
    )
  }
  if (version === undefined) return children
  return (
    <PublishedDesign page={page} version={version} waiting={waiting}>
      {children}
      <FocusFirst />
    </PublishedDesign>
  )
}

/**
 * A window gives the focus to its first input when it opens. With a design the inputs come a moment
 * later, and by then the window's own × has it: so once more, when they are there.
 */
function FocusFirst() {
  const mark = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const content = mark.current?.closest<HTMLElement>('[role="dialog"]')
    const active = document.activeElement
    if (!content || !(active === content || (active instanceof HTMLElement && content.contains(active) && active.matches('[data-slot$="-close"]')))) return
    const inputs = content.querySelectorAll<HTMLElement>('input:not([type="hidden"]), select, textarea, button, [tabindex]')
    Array.from(inputs)
      .find((input) => input.tabIndex >= 0 && !input.matches(':disabled, [data-slot$="-close"]') && !input.closest('[hidden], [aria-hidden="true"]'))
      ?.focus()
  }, [])
  return <span ref={mark} hidden />
}

type Places = ReadonlyMap<string, PartPlace>
type Put = (id: string, place: PartPlace | null) => void
const none: ReadonlySet<string> = new Set()

/** The page inside a drawn design: each part goes where the design has its element. `hidden`: the parts it hides on the device in use. */
function PlacedPage({ page, design, hidden = none, canvas = false, children }: { page: AppPageDefinition; design: ReactNode; hidden?: ReadonlySet<string>; canvas?: boolean; children: ReactNode }) {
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
  const parts = useMemo<PagePlaces>(
    () => ({
      canvas,
      knows: (id) => Object.hasOwn(page.parts, id),
      at: (id) => places.get(id),
      hidden,
      shows: (id, inputs) => inputs.has(id) || Object.keys(page.parts[id]?.fields ?? {}).some((field) => inputs.has(field)),
    }),
    [page, canvas, hidden, places],
  )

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

/** The parts a design has, each with the devices it shows on: its own setting and those of the rows around it. */
function partsIn(page: AppPageDefinition, design: BuilderPage): ReadonlyMap<string, Partial<Visibility>[]> {
  const parts = new Map<string, Partial<Visibility>[]>()
  const visit = (node: unknown, around: Partial<Visibility>[]) => {
    if (typeof node !== 'object' || node === null) return
    const { type, props, visibility, columns, elements } = node as { type?: unknown; props?: { part?: unknown }; visibility?: Partial<Visibility>; columns?: unknown; elements?: unknown }
    const shows = visibility ? [...around, visibility] : around
    const id = type === 'app_part' ? partOf(page, props?.part) : null
    if (id !== null) parts.set(id, shows)
    for (const list of [columns, elements]) if (Array.isArray(list)) list.forEach((inner) => visit(inner, shows))
  }
  if (Array.isArray(design.sections)) design.sections.forEach((section) => visit(section, []))
  return parts
}

/** Whether the design holds the page as a whole, or every part it cannot do without. */
export function isComplete(page: AppPageDefinition, design: BuilderPage): boolean {
  const parts = partsIn(page, design)
  return needsOf(page, (id) => parts.has(id)).every((id) => parts.has(id))
}

/** U5: the parts the design hides on the device in use. */
function useHiddenParts(page: AppPageDefinition, design: BuilderPage | undefined): ReadonlySet<string> {
  const device = useViewportDevice()
  return useMemo(() => {
    const parts = design ? [...partsIn(page, design)] : []
    return new Set(parts.flatMap(([id, shows]) => (shows.some((on) => on[device] === false) ? [id] : [])))
  }, [page, design, device])
}

/**
 * The design with other node ids. On the canvas of a window the page behind it is drawn by its own
 * design, and the editor finds, outlines and styles what it edits by id: both have a `p-header`.
 */
function withOtherIds(design: BuilderPage): BuilderPage {
  let count = 0
  const renamed = <T,>(node: T): T => {
    if (typeof node !== 'object' || node === null) return node
    const { columns, elements } = node as { columns?: unknown; elements?: unknown }
    return { ...node, id: `behind-${++count}`, ...(Array.isArray(columns) && { columns: columns.map(renamed) }), ...(Array.isArray(elements) && { elements: elements.map(renamed) }) }
  }
  return { ...design, sections: design.sections.map(renamed), device_order: null }
}

/**
 * Decided once, when the page is opened: the design, or the page as it was built when no design came.
 * To change between them opens the page anew, and what a person has typed on it would be lost. Later
 * only the same version in another language is taken in; another version shows the next time.
 */
function PublishedDesign({ page, version, waiting = <LoadingState rows={5} />, children }: { page: AppPageDefinition; version: number; waiting?: ReactNode; children: ReactNode }) {
  const { locale } = useI18n()
  const { data, isError } = useAppDesignQuery(page.id, version, locale)
  const [opened, setOpened] = useState<BuilderPage | 'original'>()
  // The code that draws it: if it is there already, the design is drawn in the same go.
  const [Drawn] = useState<ReturnType<typeof designedPage>>(designedPage)
  const hidden = useHiddenParts(page, opened === 'original' ? undefined : opened)
  const onCanvas = use(AppCanvasCtx) !== null
  const drawn = useMemo(() => (typeof opened === 'object' && onCanvas ? withOtherIds(opened) : opened), [opened, onCanvas])
  if (opened === undefined && (data || isError)) setOpened(data && isComplete(page, data) ? data : 'original')
  if (typeof opened === 'object' && data && data !== opened && data.document.version === opened.document.version) setOpened(data)
  if (opened === 'original') return children
  if (!opened || typeof drawn !== 'object') return waiting

  return (
    <DesignBoundary design={opened} page={page.id} fallback={children}>
      <Suspense fallback={waiting}>
        <PlacedPage page={page} design={<Drawn design={drawn} locale={locale} />} hidden={hidden}>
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
