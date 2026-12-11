import { useState } from 'react'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { elementNode } from '@/storefront/builder/test-payload'
import type { Element, LogoElement } from '@/storefront/builder/types'
import { renderWithQuery } from '@/test/utils'
import { B4Form } from './b4-forms'
import { validateNode } from './validate'

/** LW: the builder logo's optional Width box (empty = Auto, the width follows the height). */

const logo = (props: Partial<LogoElement['props']> = {}) => elementNode('logo', 'e_logo01', { height: 48, link: { url: '/' }, ...props })

function renderLogoForm(initial: Element) {
  const seen: Element[] = []
  function Harness() {
    const [current, setCurrent] = useState(initial)
    return (
      <B4Form
        node={current}
        onChange={(next) => {
          seen.push(next)
          setCurrent(next)
        }}
        errors={{}}
        bangla={false}
        context="header"
      />
    )
  }
  renderWithQuery(
    <MemoryRouter>
      <Harness />
    </MemoryRouter>,
  )
  return seen
}

afterEach(() => resetAdminLocale())

describe('builder logo width', () => {
  it('starts empty (Auto) and sets, then clears, the width', async () => {
    const user = userEvent.setup()
    const seen = renderLogoForm(logo())
    const box = screen.getByRole('spinbutton', { name: 'Width' })
    expect(box).toHaveValue(null)
    expect(box).toHaveAttribute('placeholder', 'Auto')
    expect(screen.getByText('40–600 px. Leave empty to size the logo by its height.')).toBeInTheDocument()

    await user.type(box, '220')
    expect((seen.at(-1) as LogoElement).props.width).toBe(220)
    expect(screen.getByText(/the picture follows the width/)).toBeInTheDocument()

    await user.clear(box)
    expect((seen.at(-1) as LogoElement).props.width).toBeNull()
  })

  it('checks the width range like the server', () => {
    const errors = (props: Partial<LogoElement['props']>) => validateNode(logo(props), { context: 'header' }).map((problem) => problem.path)
    expect(errors({ width: 600 })).toEqual([])
    expect(errors({ width: null })).toEqual([])
    expect(errors({ width: 39 })).toContain('props.width')
    expect(errors({ width: 601 })).toContain('props.width')
  })

  it('shows the box in Bangla', async () => {
    await setAdminLocale('bn')
    renderLogoForm(logo({ width: 200 }))
    expect(screen.getByRole('spinbutton', { name: 'প্রস্থ' })).toHaveValue(200)
  })
})
