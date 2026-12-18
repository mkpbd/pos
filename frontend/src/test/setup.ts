import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import { forgetInspectorGroups } from '@/features/store-builder/inspector/group-memory'
import { forgetCheckoutDrafts } from '@/storefront/checkout/draft'

// findBy*/waitFor default to 1 s, which page tests overrun when the machine is busy.
configure({ asyncUtilTimeout: 5000 })

afterEach(() => {
  cleanup()
  // B23b: the page builder remembers its inspector groups' open state for the session; tests start fresh.
  forgetInspectorGroups()
  // CX1: the checkout keeps what was typed for the tab; tests start fresh.
  forgetCheckoutDrafts()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

// jsdom lacks matchMedia, which the theme store and responsive components query.
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
})

// jsdom lacks ResizeObserver and pointer capture, which Radix primitives (checkbox, select) use.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver
Element.prototype.hasPointerCapture ??= () => false
Element.prototype.releasePointerCapture ??= () => {}
Element.prototype.scrollIntoView ??= () => {}
