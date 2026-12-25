import { Component, createContext, lazy, Suspense, use, type ErrorInfo, type ReactNode } from 'react'
import { LoadingState } from '@/components/common/state-views'
import { useI18n } from '@/i18n/use-i18n'
import { AppPartsCtx } from '@/storefront/builder/app/app-parts'
import type { BuilderPage, RenderElement } from '@/storefront/builder/types'
import { useAppDesignQuery } from './api'
import type { AppPageDefinition, FieldId, PartId } from './define-page'
import { designedView, partOf, STANDARD_VIEW, type PartView } from './part-view'
import { usePublishedVersion } from './published-version'

/*
 * U1: an application page that can be designed with the page builder. The page keeps its data,
 * permissions, actions and dialogs, and hands over its parts one by one; this draws them
 *
 * - in their usual places (`children`) when the page has no published design: the same page as
 *   without the builder, with no request and no code more;
 * - where the published design puts them, with the words, styles and extra content it adds;
 * - on the editor's canvas, by the draft (AppCanvasCtx, ./canvas).
 *
 * Whatever goes wrong with a design (it cannot be loaded or drawn, or it lacks a part the page
 * cannot do without), the page is drawn in its usual way. `?original=1` asks for that.
 */

/** The parts of a page, each drawn from its view (./part-view.tsx). */
export type AppPageParts<P extends AppPageDefinition> = { [K in PartId<P>]: (view: PartView<FieldId<P, K>>) => ReactNode }

/** The draft on the editor's canvas: the page it is for, and what the canvas draws in its place. */
export const AppCanvasCtx = createContext<{ page: string; content: ReactNode } | null>(null)

const DesignedPage = lazy(() => import('./designed-page'))

type Props<P extends AppPageDefinition> = {
  page: P
  parts: AppPageParts<P>
  /** Around the whole page wherever it is drawn by a design (tabs whose list and panels are separate parts). */
  frame?: (content: ReactNode) => ReactNode
  /** The page as it always was, from its parts. */
  children: (part: (id: PartId<P>) => ReactNode) => ReactNode
}

export function AppPage<P extends AppPageDefinition>({ page, parts, frame = (content) => content, children }: Props<P>) {
  const { t } = useI18n()
  const canvas = use(AppCanvasCtx)
  const version = usePublishedVersion(page.id)

  const draw = (onCanvas: boolean) => (element: RenderElement) => {
    const props = element.props as { part?: unknown; fields?: unknown }
    const id = partOf(page, props.part)
    if (id === null) return null
    const content = parts[id as PartId<P>](designedView(page.parts[id]!, props.fields, onCanvas) as PartView<never>)
    // A part with nothing to show right now can still be found and moved on the canvas.
    return content || !onCanvas ? content : <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">{t('appDesigns.canvas.nothingNow', { part: t(page.parts[id]!.label) })}</p>
  }

  if (canvas?.page === page.id) return <AppPartsCtx value={draw(true)}>{frame(canvas.content)}</AppPartsCtx>

  const original = children((id) => parts[id](STANDARD_VIEW as PartView<never>))
  if (version === undefined) return original

  return (
    <PublishedDesign page={page} version={version} original={original}>
      {(content) => <AppPartsCtx value={draw(false)}>{frame(content)}</AppPartsCtx>}
    </PublishedDesign>
  )
}

/** Whether the design holds every part the page cannot do without. */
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
  return Object.entries(page.parts).every(([id, part]) => part.required !== true || drawn.has(id))
}

function PublishedDesign({ page, version, original, children }: { page: AppPageDefinition; version: number; original: ReactNode; children: (content: ReactNode) => ReactNode }) {
  const { locale } = useI18n()
  const { data, isError } = useAppDesignQuery(page.id, version, locale)
  if (isError || (data && !isComplete(page, data))) return original
  if (!data) return <LoadingState rows={5} />

  return (
    <DesignBoundary design={data} page={page.id} fallback={original}>
      <Suspense fallback={<LoadingState rows={5} />}>{children(<DesignedPage design={data} locale={locale} />)}</Suspense>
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
