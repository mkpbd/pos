import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from '@testing-library/react'
import { useCartStore } from '@/features/pos/cart-store'
import { uploadPicture } from '@/features/store-builder/media-upload'
import { api } from '@/lib/api/client'
import { saveBlob } from '@/lib/api/download'
import { appCanvasPage, appCanvasUrl } from './address'
import { makeReadOnly, ReadOnlyWindowError } from './read-only-window'

/* U1: the page builder's canvas shows a real application page; nothing in that window may change data. */

const sent = vi.fn<typeof fetch>()
const opened = vi.fn()
let restore: () => void

beforeEach(() => {
  sent.mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ success: true, data: { id: 1 }, meta: {} }), { status: 200, headers: { 'Content-Type': 'application/json' } })))
  const before = { fetch: window.fetch, xhr: XMLHttpRequest.prototype.open, submit: HTMLFormElement.prototype.submit, click: HTMLElement.prototype.click, open: window.open, print: window.print, storage: Object.getOwnPropertyDescriptors(Storage.prototype) }
  window.localStorage.setItem('pos-carts', '{"kept":1}')
  window.fetch = sent
  XMLHttpRequest.prototype.open = opened
  makeReadOnly()
  restore = () => {
    window.fetch = before.fetch
    XMLHttpRequest.prototype.open = before.xhr
    HTMLFormElement.prototype.submit = before.submit
    HTMLElement.prototype.click = before.click
    window.open = before.open
    window.print = before.print
    Object.defineProperties(Storage.prototype, before.storage)
    Reflect.deleteProperty(window.navigator, 'sendBeacon')
  }
})

afterEach(() => {
  restore()
  sent.mockReset()
  opened.mockReset()
})

describe('the canvas window is read only (U1)', () => {
  it('lets the page read', async () => {
    await expect(api.get('/customers', { query: { page: 1 } })).resolves.toMatchObject({ data: { id: 1 } })
    await window.fetch(new Request('http://localhost/api/v1/customers'))
    expect(sent).toHaveBeenCalledTimes(2)
    new XMLHttpRequest().open('GET', '/api/v1/customers')
    expect(opened).toHaveBeenCalledTimes(1)
  })

  it('sends nothing that changes data, whichever method the API client uses', async () => {
    for (const change of [() => api.post('/customers', { name: 'x' }), () => api.put('/customers/1', {}), () => api.patch('/customers/1', {}), () => api.delete('/customers/1')]) {
      await expect(change()).rejects.toThrow()
    }
    await expect(window.fetch('/api/v1/customers', { method: 'post' })).rejects.toBeInstanceOf(ReadOnlyWindowError)
    await expect(window.fetch(new Request('http://localhost/api/v1/customers/1', { method: 'DELETE' }))).rejects.toBeInstanceOf(ReadOnlyWindowError)
    expect(sent).not.toHaveBeenCalled()
  })

  it('refuses uploads, beacons and plain forms', async () => {
    await expect(Promise.resolve().then(() => uploadPicture(new File(['x'], 'x.png', { type: 'image/png' })))).rejects.toThrow()
    expect(() => new XMLHttpRequest().open('post', '/api/v1/media')).toThrow(ReadOnlyWindowError)
    expect(window.navigator.sendBeacon('/api/v1/x', '{}')).toBe(false)
    const form = document.createElement('form')
    expect(() => form.submit()).not.toThrow()
    expect(opened).not.toHaveBeenCalled()
    expect(sent).not.toHaveBeenCalled()
  })

  it('saves no file and opens no window', () => {
    const clicked = vi.fn((event: Event) => event.preventDefault())
    document.addEventListener('click', clicked)
    URL.createObjectURL ??= () => 'blob:x'
    URL.revokeObjectURL ??= () => undefined
    saveBlob(new Blob(['x']), 'x.csv')
    document.removeEventListener('click', clicked)
    expect(clicked).not.toHaveBeenCalled()
    expect(window.open('https://example.test')).toBeNull()
    expect(() => window.print()).not.toThrow()
  })
})

describe('what the browser keeps for the real pages (U2)', () => {
  it('is read, never written: the cart and the lock of a till open in another tab stay as they are', () => {
    const branch = 'b-1'
    act(() => useCartStore.getState().update(branch, (cart) => ({ ...cart, notes: 'from the canvas' })))
    expect(useCartStore.getState().carts[branch]!.notes).toBe('from the canvas')
    window.localStorage.removeItem('pos-carts')
    window.localStorage.clear()
    window.sessionStorage.setItem('x', '1')
    expect(window.localStorage.getItem('pos-carts')).toBe('{"kept":1}')
    expect(window.sessionStorage.getItem('x')).toBeNull()
  })
})

describe('the canvas address', () => {
  it('names the page, and nothing else of the admin is taken for a canvas', () => {
    expect(appCanvasUrl('customers.list')).toBe('/admin/app-canvas/customers.list')
    expect(appCanvasPage(appCanvasUrl('customers.list'))).toBe('customers.list')
    expect(appCanvasPage('/admin/app-canvas/customers.list/')).toBe('customers.list')
    expect(appCanvasPage('/admin/app-canvas/%E0%A4%A')).toBe('')
    for (const other of ['/admin', '/admin/', '/admin/customers', '/admin/app-canvas', '/admin/builder-canvas']) expect(appCanvasPage(other)).toBeNull()
  })
})
