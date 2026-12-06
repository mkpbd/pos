import { act, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { bootstrapFixture } from '../../test-fixtures'
import { samplePage } from '../test-payload'
import { CanvasApp } from './canvas-app'
import { envelope, type ParentMessage } from './protocol'
import { createCanvasQueryClient } from './query-client'

/* B24b: the store's header and footer drawn dimmed around a page, with "Edit header" / "Edit footer" chips. */

const ORIGIN = window.location.origin

function mount() {
  const posted: { type: string; [key: string]: unknown }[] = []
  vi.spyOn(window, 'postMessage').mockImplementation((data: unknown) => {
    posted.push(data as { type: string })
  })
  render(
    <QueryClientProvider client={createCanvasQueryClient()}>
      <MemoryRouter>
        <CanvasApp parent={window} origin={ORIGIN} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const send = (data: ParentMessage) => act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: ORIGIN, source: window })))
  return { posted, send }
}

const header = samplePage({ key: 'header', source: 'draft' })
const footer = samplePage({ key: 'footer', source: 'draft' })
const empty = (overrides: Partial<Extract<ParentMessage, { type: 'render' }>> = {}): ParentMessage => ({
  type: 'render', sections: [], data: {}, media: {}, selection: null, hover: null, errors: [], device: 'desktop', pending: [], emptyText: 'This page is empty.', ...overrides,
})

describe('canvas: header and footer around the page (B24b)', () => {
  it('draws them dimmed and read-only above and below the page; only the chips do something', async () => {
    const { posted, send } = mount()
    send({ type: 'init', bootstrap: bootstrapFixture(), locale: 'en' })
    send(empty())
    send({ type: 'chrome', header, footer })

    const top = await screen.findByTestId('canvas-chrome-header')
    const bottom = screen.getByTestId('canvas-chrome-footer')
    const page = screen.getByTestId('canvas-empty')
    expect(top.compareDocumentPosition(page) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(page.compareDocumentPosition(bottom) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const drawn = screen.getByTestId('canvas-chrome-header-page').parentElement!
    expect(drawn).toHaveAttribute('inert')
    expect(drawn).toHaveAttribute('aria-hidden', 'true')
    expect(drawn.className).toContain('opacity-50')

    // A click on the header selects nothing and follows no link.
    const link = top.querySelector('a[href]')!
    const before = posted.length
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    link.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
    expect(posted.slice(before).some((m) => m.type === 'click')).toBe(false)

    // Its nodes are not the page's: no rects for them.
    await waitFor(() => expect(posted.some((m) => m.type === 'rects')).toBe(true))
    const rects = posted.filter((m) => m.type === 'rects').at(-1) as unknown as { nodes: Record<string, unknown> }
    expect(Object.keys(rects.nodes)).toEqual([])

    // The chips ask the editor to open the header / footer.
    screen.getByRole('button', { name: 'Edit header' }).click()
    expect(posted.at(-1)).toMatchObject({ type: 'open-part', part: 'header' })
    screen.getByRole('button', { name: 'Edit footer' }).click()
    expect(posted.at(-1)).toMatchObject({ type: 'open-part', part: 'footer' })

    // Cleared by the editor (nulls), or never drawn for an empty payload.
    send({ type: 'chrome', header: null, footer: { ...footer, sections: [] } })
    await waitFor(() => expect(screen.queryByTestId('canvas-chrome-header')).toBeNull())
    expect(screen.queryByTestId('canvas-chrome-footer')).toBeNull()
  })

  it('phones see the phone header; header, footer and popup documents draw no chrome', async () => {
    const { send } = mount()
    send({ type: 'init', bootstrap: bootstrapFixture(), locale: 'en' })
    send(empty({ device: 'mobile' }))
    send({ type: 'chrome', header, footer })
    const top = await screen.findByTestId('canvas-chrome-header')
    expect(top.querySelector('[data-testid="canvas-chrome-header-page"]')).not.toBeNull()

    send(empty({ surroundings: 'header' }))
    await waitFor(() => expect(screen.queryByTestId('canvas-chrome-header')).toBeNull())
    expect(screen.queryByTestId('canvas-chrome-footer')).toBeNull()
    send(empty({ surroundings: 'footer' }))
    expect(screen.queryByTestId('canvas-chrome-footer')).toBeNull()
  })
})
