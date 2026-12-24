import { act, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { bootstrapFixture } from '../../test-fixtures'
import { documentOf, elementNode, payloadOf } from '../test-payload'
import { PageRenderer } from '../page-renderer'
import { CanvasApp } from './canvas-app'
import { envelope, type ParentMessage } from './protocol'
import { createCanvasQueryClient } from './query-client'

/*
 * R24: empty boxes on the canvas say what to do. An Image with no picture shows "Choose a picture"
 * (a click on it opens the picker, as a double-click does); an empty column says how to fill it.
 * The draft preview and the storefront draw them as before.
 */

const ORIGIN = window.location.origin
const doc = documentOf([elementNode('image', 'e_pic', { media_id: null }), elementNode('image', 'e_lost', { media_id: 'm_gone' })], [])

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

const frame = (): ParentMessage => ({
  type: 'render',
  sections: doc.sections as never,
  data: {},
  media: {},
  selection: null,
  hover: null,
  errors: [],
  device: 'desktop',
  pending: [],
})

describe('R24: empty boxes say what to do', () => {
  it('an Image with no picture says "Choose a picture"; clicking it selects and opens the picker', async () => {
    const { posted, send } = mount()
    send({ type: 'init', bootstrap: bootstrapFixture(), locale: 'en' })
    send(frame())
    const hint = await screen.findByTestId('canvas-choose-image')
    expect(hint).toHaveTextContent('Choose a picture')
    // Only the image with no picture chosen; one whose picture is missing stays a plain box.
    expect(screen.getAllByTestId('canvas-choose-image')).toHaveLength(1)
    expect(hint.closest('[data-b]')).toHaveAttribute('data-b', 'e_pic')

    hint.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(posted.slice(-2)).toEqual([expect.objectContaining({ type: 'click', id: 'e_pic' }), expect.objectContaining({ type: 'image-replace', id: 'e_pic', target: 'image' })])

    // A click elsewhere in the box only selects.
    const count = posted.length
    hint.closest('[data-b]')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(posted.slice(count).map((m) => m.type)).toEqual(['click'])
  })

  it('an empty column says how to fill it, in the canvas language', async () => {
    const { send } = mount()
    send({ type: 'init', bootstrap: bootstrapFixture(), locale: 'en' })
    send(frame())
    await screen.findByTestId('canvas-choose-image')
    expect(screen.getByTestId('canvas-empty-column').textContent).toBe(
      '.b-col:empty::before{content:"Drag an element here, or click one in Add";display:flex;align-items:center;justify-content:center;min-height:72px;padding:0 12px;text-align:center;font:14px/1.4 system-ui,sans-serif;color:#64748b;pointer-events:none}',
    )

    send({ type: 'init', bootstrap: bootstrapFixture(), locale: 'bn' })
    await waitFor(() => expect(screen.getByTestId('canvas-choose-image')).toHaveTextContent('একটি ছবি বাছুন'))
    expect(screen.getByTestId('canvas-empty-column').textContent).toContain('content:"এখানে একটি এলিমেন্ট টেনে আনুন')
  })

  it('the draft preview keeps a plain box; the storefront leaves the image out', () => {
    const { container, unmount } = render(
      <MemoryRouter>
        <PageRenderer page={payloadOf(doc, { source: 'draft' })} />
      </MemoryRouter>,
    )
    const box = container.querySelector('[data-b="e_pic"]')
    expect(box).toHaveAttribute('aria-hidden', 'true')
    expect(box).toBeEmptyDOMElement()
    expect(screen.queryByText('Choose a picture')).not.toBeInTheDocument()
    unmount()

    const published = render(
      <MemoryRouter>
        <PageRenderer page={payloadOf(doc)} />
      </MemoryRouter>,
    )
    expect(published.container.querySelector('[data-b="e_pic"]')).toBeNull()
  })
})
