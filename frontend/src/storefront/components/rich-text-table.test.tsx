import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { RichText } from './rich-text'

/** RT: a table in a product description (or any rich text) never widens the page on a phone. */

const readCss = async () => {
  // A runtime specifier keeps Node types out of the app build (as in fonts.test.ts).
  const fsModule = 'node:fs'
  const { readFileSync } = (await import(/* @vite-ignore */ fsModule)) as { readFileSync(path: string, encoding: 'utf8'): string }
  return readFileSync(`${(globalThis as unknown as { process: { cwd(): string } }).process.cwd()}/src/storefront/storefront.css`, 'utf8')
}

/** The declarations of the first rule whose selector is exactly `selector`. */
const ruleBody = (css: string, selector: string) => {
  const start = css.indexOf(`${selector} {`)
  expect(start, `${selector} rule`).toBeGreaterThan(-1)
  return css.slice(start, css.indexOf('}', start)).replace(/\s+/g, ' ')
}

describe('rich text tables in the store', () => {
  it('renders the description table inside the rich text box', () => {
    const html = '<p>Sizes:</p><table><tbody><tr><th colspan="1" rowspan="1"><p>Size</p></th><th><p>Chest</p></th></tr><tr><td><p>M</p></td><td><p>40 in</p></td></tr></tbody></table>'
    const { container } = render(<MemoryRouter><RichText html={html} className="max-w-3xl" /></MemoryRouter>)

    const table = container.querySelector('.sf-rich-text > table')
    expect(table).not.toBeNull()
    expect(table?.querySelectorAll('th')).toHaveLength(2)
    expect(table?.textContent).toContain('40 in')
  })

  it('makes tables their own sideways scroll box with readable cells and theme borders', async () => {
    const css = await readCss()
    const table = ruleBody(css, '.sf-rich-text table')
    expect(table).toContain('display: block')
    expect(table).toContain('max-width: 100%')
    expect(table).toContain('overflow-x: auto')
    expect(table).toContain('border-collapse: collapse')

    const cells = ruleBody(css, '.sf-rich-text :is(th, td)')
    expect(cells).toMatch(/min-width: \d/)
    expect(cells).toContain('border: 1px solid var(--sf-border)')
    expect(cells).toContain('white-space: normal')
    expect(ruleBody(css, '.sf-rich-text th')).toContain('var(--sf-border)')
    // The rule lives in one place (the RT block), not also nested in .sf-rich-text.
    expect(css).not.toMatch(/& table \{/)
  })
})
