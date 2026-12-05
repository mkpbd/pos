import { act, fireEvent, screen, within } from '@testing-library/react'
import { routes } from '@/app/routes'
import { envelope, type CanvasMessage, type ParentMessage } from '@/storefront/builder/canvas/protocol'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import type { BuilderContent } from '@/storefront/builder/types'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { bigDocument } from './big-document'
import { flattenLayers, LAYER_ROW_HEIGHT } from './layers'
import { counters, resetCounters } from './perf-counters'
import { detail, seedFullMode } from './test-helpers'

/*
 * B22c (tests only): the editor opened on the big document, with the canvas answering `ready` and
 * every message to it recorded, for the benchmark and the render budget.
 */

export type Sent = { type: string; bytes: number; message: ParentMessage }

export async function mountBigEditor(content: BuilderContent = bigDocument()) {
  seedFullMode()
  mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish'] })),
    'GET /storefront/builder/documents/doc-1': ok(detail(content, 3)),
    'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
    'GET /storefront/builder/canvas-context': ok({ bootstrap: bootstrapFixture(), store_url: 'https://shop.test', locales: ['en'] }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
    'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
    'PUT /storefront/builder/documents/doc-1/draft': (init) => {
      const body = JSON.parse(String(init.body)) as { revision: number; content: BuilderContent }
      return ok(detail(body.content, body.revision + 1))
    },
  })
  renderRoutes(routes, '/storefront/builder/doc-1')
  const frame = (await screen.findByTitle(/Page canvas/, {}, { timeout: 10_000 })) as HTMLIFrameElement
  const sent: Sent[] = []
  vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation((data: unknown) => {
    const message = data as ParentMessage
    sent.push({ type: message.type, bytes: JSON.stringify(message).length, message })
  })
  const fromCanvas = (data: CanvasMessage) => act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: frame.contentWindow })))
  fromCanvas({ type: 'ready' })
  fireEvent.mouseDown(screen.getByRole('button', { name: 'Layers' }))
  fireEvent.click(screen.getByRole('button', { name: 'Layers' }))
  const tree = await screen.findByRole('tree', { name: 'Page layers' })
  return { sent, fromCanvas, tree }
}

/**
 * B23a: scrolls Layers to a node's row (a long list draws only the rows near what is on screen).
 * The row's place is read from `content` (the big document unless given).
 */
export function showLayer(id: string, content: BuilderContent = bigDocument()) {
  const index = flattenLayers(content).findIndex((row) => row.node.id === id)
  const list = screen.getByTestId('layers-scroll')
  list.scrollTop = Math.max(0, index) * LAYER_ROW_HEIGHT
  fireEvent.scroll(list)
}

/** The Layers row button of a node (scrolled to first when its row isn't drawn). */
export function layerButton(id: string): HTMLElement {
  if (!screen.queryByTestId(`layer-${id}`)) showLayer(id)
  const row = screen.getByTestId(`layer-${id}`)
  return within(row).getAllByRole('button').find((b) => b.dataset.layerId === id)!
}

/** Lets pending animation frames and short timers run (the canvas message is sent on the next frame). */
export async function settle(ms = 20) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

export type Measure = { ms: number; commits: Record<string, number>; durations: Record<string, number>; messages: number; bytes: number }

/** Runs `step`, then reports its time, the commits per counter and the canvas messages it caused. */
export async function measure(sent: Sent[], step: () => void | Promise<void>): Promise<Measure> {
  resetCounters()
  const before = sent.length
  const start = performance.now()
  await act(async () => {
    await step()
  })
  const ms = performance.now() - start
  await settle()
  const renders = sent.slice(before).filter((m) => m.type === 'render' || m.type === 'render-patch')
  return {
    ms,
    commits: Object.fromEntries(Object.entries(counters).map(([k, v]) => [k, v.commits])),
    durations: Object.fromEntries(Object.entries(counters).map(([k, v]) => [k, v.ms])),
    messages: renders.length,
    bytes: renders.reduce((sum, m) => sum + m.bytes, 0),
  }
}
