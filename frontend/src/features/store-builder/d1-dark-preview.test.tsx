import { createRef } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { CanvasApp } from '@/storefront/builder/canvas/canvas-app'
import { BUILDER_SOURCE, envelope, PROTOCOL_VERSION, readParentMessage, type CanvasMessage, type ParentMessage } from '@/storefront/builder/canvas/protocol'
import { createCanvasQueryClient } from '@/storefront/builder/canvas/query-client'
import { samplePage } from '@/storefront/builder/test-payload'
import { darkThemeColors } from '@/storefront/dark-palette'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { setAdminLocale, resetAdminLocale } from '@/i18n/runtime'
import { CanvasFrame, type CanvasHandle } from './canvas-frame'
import { PREVIEW_KEY, resetPreviewPrefs } from './preview-size'
import { createEditorStore, EditorStoreContext } from './store'
import { detail } from './test-helpers'
import { Toolbar } from './toolbar'

/*
 * D1: the View menu's "Preview dark" — remembered in this browser, sent to the canvas as
 * `preview-dark {on}` (on change and after each ready), and the canvas drawing the store's dark colours.
 */

const ORIGIN = window.location.origin
const root = document.documentElement

afterEach(async () => {
  window.localStorage.removeItem(PREVIEW_KEY)
  resetPreviewPrefs()
  root.removeAttribute('data-sf-scheme')
  await resetAdminLocale()
})

function toolbar() {
  const store = createEditorStore(detail())
  const noop = () => {}
  render(
    <MemoryRouter>
      <TooltipProvider>
        <EditorStoreContext value={store}>
          <Toolbar canPublish onRename={async () => {}} onPreview={noop} onPublish={noop} onDiscard={noop} onHistory={noop} onShowProblem={noop} previewAs={false} onPlayPage={noop} />
        </EditorStoreContext>
      </TooltipProvider>
    </MemoryRouter>,
  )
}

function canvasFrame() {
  const page = samplePage({ source: 'draft' })
  const props = {
    bootstrap: bootstrapFixture(),
    locale: 'en',
    sections: page.sections,
    data: page.data,
    media: page.media,
    pending: [],
    selection: null,
    hover: null,
    errorIds: [],
    device: 'desktop' as const,
    dragging: false,
    indicator: null,
    onSelect: vi.fn(),
    onHover: vi.fn(),
    onKey: vi.fn(),
    toolbar: () => null,
    hoverLabel: (id: string) => id,
    handleRef: createRef<CanvasHandle>(),
  }
  render(<CanvasFrame {...props} />)
  const child = (screen.getByTitle(/Page canvas/) as HTMLIFrameElement).contentWindow!
  const posted: ParentMessage[] = []
  vi.spyOn(child, 'postMessage').mockImplementation((data: unknown) => void posted.push(data as ParentMessage))
  const ready = () => act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope({ type: 'ready' } as CanvasMessage), origin: ORIGIN, source: child })))
  return { posted, ready }
}

const darkMessages = (posted: ParentMessage[]) => posted.filter((m) => m.type === 'preview-dark')

describe('D1 Preview dark (editor)', () => {
  it('the View menu switch is off by default, marks the View button and is remembered; the canvas hears it', async () => {
    const user = userEvent.setup()
    const { posted, ready } = canvasFrame()
    ready()
    // A new canvas starts light: nothing to send.
    expect(darkMessages(posted)).toEqual([])

    toolbar()
    await user.click(screen.getByRole('button', { name: 'View' }))
    const toggle = await screen.findByRole('switch', { name: 'Preview dark' })
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    await user.click(toggle)
    expect(screen.getByRole('switch', { name: 'Preview dark' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('view-menu-button')).toHaveAccessibleName('View (a preview is on)')
    expect(JSON.parse(window.localStorage.getItem(PREVIEW_KEY)!).dark).toBe(true)
    expect(darkMessages(posted)).toEqual([expect.objectContaining({ on: true })])

    // A reloaded canvas page hears it again.
    posted.length = 0
    ready()
    expect(darkMessages(posted)).toEqual([expect.objectContaining({ on: true })])
    await user.click(screen.getByRole('switch', { name: 'Preview dark' }))
    expect(darkMessages(posted).at(-1)).toMatchObject({ on: false })
  })

  it('in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    toolbar()
    await user.click(screen.getByTestId('view-menu-button'))
    expect(await screen.findByRole('switch', { name: 'ডার্ক প্রিভিউ' })).toBeInTheDocument()
  })

  it('preview-dark is a parent message', () => {
    const event = new MessageEvent('message', { data: envelope({ type: 'preview-dark', on: true }), origin: ORIGIN, source: window })
    expect(readParentMessage(event, ORIGIN, window)).toEqual({ type: 'preview-dark', on: true, source: BUILDER_SOURCE, v: PROTOCOL_VERSION })
  })
})

describe('D1 Preview dark (canvas)', () => {
  it('draws light by default — whatever the theme’s mode — and the theme’s dark colours while on', async () => {
    vi.spyOn(window, 'postMessage').mockImplementation(() => {})
    render(
      <QueryClientProvider client={createCanvasQueryClient()}>
        <MemoryRouter>
          <CanvasApp parent={window} origin={ORIGIN} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const send = (data: ParentMessage) => act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: ORIGIN, source: window })))
    const bootstrap = bootstrapFixture()
    send({ type: 'init', bootstrap: { ...bootstrap, theme: { ...bootstrap.theme, dark_mode: 'auto' } }, locale: 'en' })
    await waitFor(() => expect(root).toHaveAttribute('data-sf-scheme', 'light'))

    send({ type: 'preview-dark', on: true })
    await waitFor(() => expect(root).toHaveAttribute('data-sf-scheme', 'dark'))
    const dark = darkThemeColors(bootstrap.theme.colors)
    expect(root.style.getPropertyValue('--sf-dark-surface')).toBe(dark.surface)
    expect(root.style.getPropertyValue('--sf-dark-text')).toBe(dark.text)
    // The light colours stay as they are underneath (storefront.css swaps the dark ones in).
    expect(root.style.getPropertyValue('--sf-surface')).toBe(bootstrap.theme.colors.surface)

    send({ type: 'preview-dark', on: false })
    await waitFor(() => expect(root).toHaveAttribute('data-sf-scheme', 'light'))
  })
})
