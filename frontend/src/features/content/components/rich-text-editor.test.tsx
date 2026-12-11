import { useState } from 'react'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { renderWithQuery } from '@/test/utils'
import { RichTextEditor } from './rich-text-editor'

/** RT: tables in the shared rich text editor (product description, pages, blog, FAQ, builder text). */

function Harness({ initial = '', onChange }: { initial?: string; onChange: (html: string) => void }) {
  const [value, setValue] = useState(initial)
  return (
    <RichTextEditor
      label="Description"
      value={value}
      onChange={(html) => {
        setValue(html)
        onChange(html)
      }}
    />
  )
}

const lastHtml = (spy: ReturnType<typeof vi.fn>) => String(spy.mock.calls.at(-1)?.[0] ?? '')
const rows = (html: string) => html.match(/<tr>/g)?.length ?? 0
const headerCells = (html: string) => html.match(/<th\b/g)?.length ?? 0

// jsdom has no layout for text ranges; ProseMirror measures one when it scrolls the selection into view.
beforeAll(() => {
  Range.prototype.getClientRects ??= () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList
  Range.prototype.getBoundingClientRect ??= () => new DOMRect()
})
afterEach(() => resetAdminLocale())

describe('RichTextEditor tables', () => {
  it('inserts a 3 × 3 table with a header row and shows the table tools only inside a table', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    renderWithQuery(<Harness initial="<p>Intro</p>" onChange={onChange} />)

    expect(screen.queryByRole('group', { name: 'Table tools' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Table' }))

    const html = lastHtml(onChange)
    expect(html).toContain('<table')
    expect(rows(html)).toBe(3)
    expect(headerCells(html)).toBe(3)
    expect(html.match(/<td\b/g)).toHaveLength(6)

    const tools = await screen.findByRole('group', { name: 'Table tools' })
    expect(tools).toBeInTheDocument()
    // No table inside a table.
    expect(screen.getByRole('button', { name: 'Table' })).toBeDisabled()
    for (const name of ['Add row', 'Add column', 'Delete row', 'Delete column', 'Delete table']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument()
    }
  })

  it('adds and deletes rows and columns, and deletes the table', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    // (A table with only empty cells counts as no text: the editor emits "" for it, as for an empty page.)
    renderWithQuery(<Harness initial="<p>Sizes</p>" onChange={onChange} />)
    await user.click(screen.getByRole('button', { name: 'Table' }))

    await user.click(await screen.findByRole('button', { name: 'Add row' }))
    expect(rows(lastHtml(onChange))).toBe(4)
    await user.click(screen.getByRole('button', { name: 'Add column' }))
    expect(headerCells(lastHtml(onChange))).toBe(4)
    await user.click(screen.getByRole('button', { name: 'Delete column' }))
    expect(headerCells(lastHtml(onChange))).toBe(3)
    await user.click(screen.getByRole('button', { name: 'Delete row' }))
    expect(rows(lastHtml(onChange))).toBe(3)

    await user.click(screen.getByRole('button', { name: 'Delete table' }))
    expect(lastHtml(onChange)).not.toContain('<table')
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Table tools' })).not.toBeInTheDocument())
  })

  it('loads a saved (sanitized) table back into the editor', () => {
    const saved = '<table><tbody><tr><th colspan="1" rowspan="1"><p>Size</p></th><th colspan="1" rowspan="1"><p>Price</p></th></tr><tr><td colspan="2" rowspan="1"><p>Ask us</p></td></tr></tbody></table>'
    renderWithQuery(<Harness initial={saved} onChange={vi.fn()} />)

    const box = screen.getByRole('textbox', { name: 'Description' })
    expect(box.querySelectorAll('th')).toHaveLength(2)
    expect(box.querySelector('td')?.getAttribute('colspan')).toBe('2')
    expect(box.textContent).toContain('Ask us')
  })

  it('names the table button and tools in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    renderWithQuery(<Harness onChange={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'টেবিল' }))
    expect(await screen.findByRole('group', { name: 'টেবিলের কাজ' })).toBeInTheDocument()
    for (const name of ['সারি যোগ করুন', 'কলাম যোগ করুন', 'সারি মুছুন', 'কলাম মুছুন', 'টেবিল মুছুন']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument()
    }
  })
})
