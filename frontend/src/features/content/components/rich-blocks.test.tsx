import { useState } from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { resetAdminLocale } from '@/i18n/runtime'
import { renderWithQuery } from '@/test/utils'
import { RichTextEditor } from './rich-text-editor'

/** CE2: design blocks in the rich text editor (button, info box, columns, FAQ item). */

function Harness({ initial = '', blocks = true, onChange }: { initial?: string; blocks?: boolean; onChange: (html: string) => void }) {
  const [value, setValue] = useState(initial)
  return (
    <RichTextEditor
      label="Page text"
      blocks={blocks}
      value={value}
      onChange={(html) => {
        setValue(html)
        onChange(html)
      }}
    />
  )
}

const lastHtml = (spy: ReturnType<typeof vi.fn>) => String(spy.mock.calls.at(-1)?.[0] ?? '')

beforeAll(() => {
  Range.prototype.getClientRects ??= () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList
  Range.prototype.getBoundingClientRect ??= () => new DOMRect()
})
afterEach(() => resetAdminLocale())

async function addBlock(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole('button', { name: 'Add block' }))
  await user.click(await screen.findByRole('menuitem', { name }))
}

describe('RichTextEditor design blocks (CE2)', () => {
  it('keeps saved blocks exactly as the server stores them', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    // The server's sanitized form of every block (HtmlSanitizerTest).
    const saved =
      '<p>Start</p>'
      + '<p class="cms-buttons"><a class="cms-btn cms-btn-outline" href="/pages/contact">Call us</a></p>'
      + '<div class="cms-box cms-box-warning"><p>Closed on Friday</p></div>'
      + '<div class="cms-cols"><div class="cms-col"><h3>One</h3><p>A</p></div><div class="cms-col"><p>B</p></div></div>'
      + '<details class="cms-faq"><summary>When do you deliver?</summary><p>In 2 days.</p></details>'
      + '<p>End</p>'
    renderWithQuery(<Harness initial={saved} onChange={onChange} />)

    const box = screen.getByRole('textbox', { name: 'Page text' })
    expect(within(box).getByText('Call us')).toBeInTheDocument()
    // Adding a block writes the whole document out again: everything else is unchanged.
    await addBlock(user, 'Info box')
    expect(lastHtml(onChange).replace(/<div class="cms-box cms-box-info">.*?<\/div>/, '')).toBe(saved)
  })

  it('adds an info box, changes its colour and deletes it', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    renderWithQuery(<Harness initial="<p>Intro</p>" onChange={onChange} />)

    expect(screen.queryByRole('group', { name: 'Block' })).not.toBeInTheDocument()
    await addBlock(user, 'Info box')
    expect(lastHtml(onChange)).toContain('<div class="cms-box cms-box-info"><p>Write an important note here')

    const tools = await screen.findByRole('group', { name: 'Block' })
    await user.click(within(tools).getByRole('button', { name: 'Amber (warning)' }))
    expect(lastHtml(onChange)).toContain('<div class="cms-box cms-box-warning">')
    expect(within(tools).getByRole('button', { name: 'Amber (warning)' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(within(tools).getByRole('button', { name: 'Delete block' }))
    expect(lastHtml(onChange)).not.toContain('cms-box')
    expect(lastHtml(onChange)).toContain('<p>Intro</p>')
  })

  it('adds a button with its text, link and style, refuses an unsafe link, and edits it', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    renderWithQuery(<Harness initial="<p>Intro</p>" onChange={onChange} />)

    await addBlock(user, 'Button')
    const text = await screen.findByLabelText('Button text')
    expect(text).toHaveValue('Shop now')
    await user.clear(text)
    await user.type(text, 'See offers')
    await user.clear(screen.getByLabelText('Link address'))
    await user.type(screen.getByLabelText('Link address'), 'javascript:alert(1)')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.getByText('Use a site path (/sale), an http(s) address or mailto:.')).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Link address'))
    await user.type(screen.getByLabelText('Link address'), '/offers')
    await user.click(screen.getByRole('radio', { name: 'Outline' }))
    await user.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(lastHtml(onChange)).toContain('<p class="cms-buttons"><a class="cms-btn cms-btn-outline" href="/offers">See offers</a></p>'))

    // The new button is selected: edit it.
    await user.click(await screen.findByRole('button', { name: 'Edit button' }))
    const edit = await screen.findByLabelText('Button text')
    expect(edit).toHaveValue('See offers')
    await user.clear(edit)
    await user.type(edit, 'All offers')
    await user.click(screen.getByRole('radio', { name: 'Filled' }))
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(lastHtml(onChange)).toContain('<a class="cms-btn" href="/offers">All offers</a>'))
  })

  it('adds two columns and a FAQ item that the store shows closed', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    renderWithQuery(<Harness initial="<p>Intro</p>" onChange={onChange} />)

    await addBlock(user, 'Two columns')
    expect(lastHtml(onChange)).toMatch(/<div class="cms-cols"><div class="cms-col"><h3>Your title<\/h3><p>Write something here.<\/p><\/div><div class="cms-col">/)
    await addBlock(user, 'FAQ item (opens on click)')
    expect(lastHtml(onChange)).toContain('<details class="cms-faq"><summary>Write the question here?</summary><p>Write the answer here.</p></details>')
    expect(lastHtml(onChange)).not.toContain('open')
  })

  it('offers no "Add block" without blocks, but keeps the blocks a text has', () => {
    const onChange = vi.fn()
    renderWithQuery(<Harness blocks={false} initial={'<div class="cms-box cms-box-success"><p>Kept</p></div>'} onChange={onChange} />)
    expect(screen.queryByRole('button', { name: 'Add block' })).not.toBeInTheDocument()
    expect(screen.getByText('Kept').closest('.cms-box')).toHaveClass('cms-box-success')
  })
})
