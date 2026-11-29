import { act, cleanup, render, screen } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { CanvasApp } from '@/storefront/builder/canvas/canvas-app'
import { envelope, type ParentMessage } from '@/storefront/builder/canvas/protocol'
import { createCanvasQueryClient } from '@/storefront/builder/canvas/query-client'
import { stableFrame } from '@/storefront/builder/canvas/stable-frame'
import { sampleMedia } from '@/storefront/builder/test-payload'
import type { BuilderContent, BuilderNode, Device } from '@/storefront/builder/types'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { bigDocument } from './big-document'
import { toRenderTree } from './render-tree'
import { deleteNode, duplicateNode, moveBy, setHidden, setNode, setProps, setVisibility, walk } from './tree'

/*
 * B22c correctness guard: the canvas keeps the last frame's unchanged sections (stableFrame, the
 * memoized sections, the per-section style cache). After 200 random edits sent one frame at a
 * time it must show exactly what a fresh canvas shows for the final document in one frame.
 */

const ORIGIN = window.location.origin
const NOW = Date.parse('2026-11-29T10:00:00Z')

/** A small seeded random generator (the same edits every run). */
function random(seed: number) {
  let state = seed
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
    return state / 2_147_483_648
  }
}

function mountCanvas() {
  vi.spyOn(window, 'postMessage').mockImplementation(() => {})
  const view = render(
    <QueryClientProvider client={createCanvasQueryClient()}>
      <MemoryRouter>
        <CanvasApp parent={window} origin={ORIGIN} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const send = (data: ParentMessage) => act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: ORIGIN, source: window })))
  send({ type: 'init', bootstrap: bootstrapFixture(), locale: 'en' })
  return { view, send }
}

function frame(content: BuilderContent, selection: string | null, device: Device = 'desktop'): ParentMessage {
  return { type: 'render', sections: toRenderTree(content, { locale: 'en', now: NOW, reveal: null }), data: {}, media: sampleMedia, selection, hover: null, errors: [], device, pending: [], surroundings: 'page' }
}

/** What the canvas shows: the page's markup and its compiled styles (React's generated ids differ between mounts). */
function drawn(): string {
  return screen.getByTestId('builder-page').outerHTML.replace(/_r_[0-9a-z]+_/g, '_r_')
}

/** A smaller big page (20 sections) keeps the run quick; every element type is in it. */
function startDocument(): BuilderContent {
  const doc = bigDocument()
  return { ...doc, sections: doc.sections.slice(0, 20) }
}

function ids(content: BuilderContent, kind: 'section' | 'element' | 'any'): BuilderNode[] {
  const nodes: BuilderNode[] = []
  walk(content, (node, info) => {
    if (kind === 'any' ? info.kind !== 'column' : info.kind === kind) nodes.push(node)
  })
  return nodes
}

function randomEdit(content: BuilderContent, next: () => number, step: number): BuilderContent {
  const pick = <T,>(list: T[]): T => list[Math.floor(next() * list.length)]!
  const elements = ids(content, 'element')
  const any = ids(content, 'any')
  switch (Math.floor(next() * 8)) {
    case 0: {
      const heading = elements.find((n) => n.type === 'heading' && next() < 0.2) ?? elements.find((n) => n.type === 'heading')
      return heading ? setProps(content, heading.id, { text: `Edited ${step}` }) : content
    }
    case 1: {
      const text = elements.find((n) => n.type === 'text' && next() < 0.2) ?? elements.find((n) => n.type === 'text')
      return text ? setProps(content, text.id, { html: `<p>Edited <em>text</em> ${step}</p>` }) : content
    }
    case 2: {
      const node = pick(any)
      return setHidden(content, node.id, !(node as { hidden?: boolean }).hidden)
    }
    case 3:
      return moveBy(content, pick(ids(content, 'section')).id, next() < 0.5 ? -1 : 1)
    case 4:
      return elements.length > 40 ? deleteNode(content, pick(elements).id) : content
    case 5:
      return duplicateNode(content, pick(elements).id).content
    case 6: {
      const node = pick(any) as BuilderNode & { style?: Record<string, unknown> }
      return setNode(content, { ...node, style: { ...(node.style ?? {}), base: { spacing: { padding: { top: `${step % 50}px` } } } } } as BuilderNode)
    }
    default: {
      const node = pick(any)
      return setVisibility(content, node.id, pick(['desktop', 'tablet', 'mobile'] as const), next() < 0.5)
    }
  }
}

describe('B22c: the canvas after many edits', () => {
  it('200 random edits, one frame each, end as a fresh full render of the final document', { timeout: 120_000 }, async () => {
    const next = random(22)
    let content = startDocument()
    const { view, send } = mountCanvas()
    await screen.findByRole('status')
    send(frame(content, null))
    await screen.findByTestId('builder-page', {}, { timeout: 20_000 })
    for (let step = 0; step < 200; step += 1) {
      content = randomEdit(content, next, step)
      send(frame(content, step % 3 === 0 ? (ids(content, 'any')[step % 10]?.id ?? null) : null))
    }
    const edited = drawn()
    view.unmount()
    cleanup()

    const fresh = mountCanvas()
    await screen.findByRole('status')
    fresh.send(frame(content, null))
    await screen.findByTestId('builder-page', {}, { timeout: 20_000 })
    // The selection outline is the canvas's own <style>, outside the page: the page itself is compared.
    expect(edited).toBe(drawn())
    expect(edited).toContain('Edited')
  })

  it('stableFrame keeps every section an edit did not touch and nothing that changed', () => {
    const doc = startDocument()
    const first = frame(doc, null) as Extract<ParentMessage, { type: 'render' }>
    const heading = ids(doc, 'element').find((n) => n.type === 'heading')!
    const edited = frame(setProps(doc, heading.id, { text: 'Changed' }), heading.id) as Extract<ParentMessage, { type: 'render' }>
    // As postMessage delivers it: a copy.
    const kept = stableFrame(first, structuredClone(edited))
    const same = kept.sections.filter((section, i) => section === first.sections[i]).length
    expect(same).toBe(first.sections.length - 1)
    expect(kept.sections).toEqual(edited.sections)
    expect(kept.media).toBe(first.media)
    // Nothing changed: the very same list.
    expect(stableFrame(kept, structuredClone(kept)).sections).toBe(kept.sections)
  })
})
