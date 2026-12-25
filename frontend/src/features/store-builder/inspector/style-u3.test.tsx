import { useState } from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import type { Device } from '@/storefront/builder/types'
import { renderWithQuery } from '@/test/utils'
import { EaseContext, type EaseUi } from '../easy/ease-context'
import { findNode } from '../tree'
import { forgetInspectorGroups } from './group-memory'
import { Inspector, type BuilderNode, type ElementsMetadata } from './index'
import { preloadInspectorForms } from './lazy-forms'
import { groupsFor } from './style-groups'

/* U3 in the inspector: Reset, the pressed and disabled look, and "Find a setting". */

vi.mock('@/features/content/components/rich-text-editor', () => ({
  RichTextEditor: ({ id, label, value, onChange }: { id?: string; label: string; value: string; onChange: (html: string) => void }) => (
    <textarea id={id} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}))

beforeAll(() => preloadInspectorForms())
beforeEach(() => forgetInspectorGroups())

const registry: ElementsMetadata = { types: [...ELEMENT_REGISTRY], limits: {}, enums: {} }
const EASY: EaseUi = { easy: true, setEasy: () => {}, available: true, tipSeen: () => true, seeTip: () => {}, lang: 'en', bangla: false }

function setup(id: string, { device = 'desktop', prepare, easy = false, locked = false }: { device?: Device; prepare?: (node: BuilderNode) => void; easy?: boolean; locked?: boolean } = {}) {
  const content = cloneSample()
  const initial = findNode(content, id)!.node
  prepare?.(initial)
  if (locked) (initial as { locked?: boolean }).locked = true
  const onChange = vi.fn()
  function Harness() {
    const [node, setNode] = useState<BuilderNode>(initial)
    const inspector = (
      <Inspector content={content} node={node} document={{ id: 'd-1', title: 'Home', path: '/', published: null }} registry={registry} locales={['en']} errors={[]} device={device} onCommand={() => {}}
        onChange={(next, opts) => {
          onChange(next, opts)
          setNode(next)
        }}
      />
    )
    return easy ? <EaseContext value={EASY}>{inspector}</EaseContext> : inspector
  }
  const user = userEvent.setup()
  renderWithQuery(<Harness />)
  return { user, onChange, last: () => onChange.mock.calls.at(-1)?.[0] as BuilderNode }
}

const openStyle = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('tab', { name: 'Style' }))

describe('Style tab (U3 reset)', () => {
  it('resets one group as an undo step of its own, and only shows the button while there is something', async () => {
    const { user, onChange, last } = setup('e_button', { prepare: (n) => void (n.style = { base: { color: '#111111', spacing: { margin: { top: '8px' } } }, mobile: { color: '#222222' } }) })
    await openStyle(user)
    expect(screen.queryByRole('button', { name: 'Reset Hover' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Reset Colours' }))
    expect(last().style).toEqual({ base: { spacing: { margin: { top: '8px' } } }, mobile: { color: '#222222' } })
    // No coalesce key: never merged with what was typed before it.
    expect(onChange.mock.calls.at(-1)?.[1]).toBeUndefined()
    expect(screen.queryByRole('button', { name: 'Reset Colours' })).toBeNull()
  })

  it('resets every device from the computer, one device from another', async () => {
    const style = { base: { color: '#111111' }, mobile: { color: '#222222' } }
    const phone = setup('e_button', { device: 'mobile', prepare: (n) => void (n.style = structuredClone(style)) })
    await openStyle(phone.user)
    expect(screen.getByRole('button', { name: 'Reset Colours for Mobile' })).toBeInTheDocument()
    await phone.user.click(screen.getByRole('button', { name: 'Reset the style for Mobile' }))
    expect(phone.last().style).toEqual({ base: { color: '#111111' } })
    expect(screen.queryByTestId('style-reset-all')).toBeNull()
  })

  it('resets all of it on the computer', async () => {
    const { user, last } = setup('e_button', { prepare: (n) => void (n.style = { base: { color: '#111111' }, mobile: { color: '#222222' } }) })
    await openStyle(user)
    await user.click(screen.getByRole('button', { name: 'Reset all style' }))
    expect(last().style).toEqual({})
  })
})

describe('Style tab (U3 pressed and disabled)', () => {
  it('gives a button a pressed look, not a disabled one', async () => {
    const { user, last } = setup('e_button', { prepare: (n) => void (n.style = {}) })
    await openStyle(user)
    expect(screen.queryByTestId('style-group-disabled')).toBeNull()
    await user.click(within(screen.getByTestId('style-group-pressed')).getByRole('button', { name: 'While pressed' }))
    await user.click(screen.getByRole('radio', { name: 'Smaller' }))
    expect(last().style).toEqual({ base: { effects: { pressed: { transform: 'shrink' } } } })
  })

  it('gives what holds buttons and fields both, and anything else neither; on an admin page too', () => {
    const states = (type: string, still = false) => groupsFor({ id: 'e_x', type, props: {}, style: {} } as unknown as BuilderNode, still).map((g) => g.id).filter((id) => id === 'pressed' || id === 'disabled')
    expect(states('form')).toEqual(['pressed', 'disabled'])
    expect(states('checkout_submit')).toEqual(['pressed', 'disabled'])
    expect(states('app_part', true)).toEqual(['pressed', 'disabled'])
    expect(states('button')).toEqual(['pressed'])
    for (const type of ['heading', 'image', 'section', 'column', 'gallery']) expect(states(type)).toEqual([])
  })
})

describe('Find a setting (U3)', () => {
  it('finds a setting in a closed group of another tab, opens it and focuses it', async () => {
    const { user } = setup('e_heading')
    await user.click(screen.getByRole('button', { name: 'Find a setting' }))
    const input = screen.getByRole('combobox', { name: 'Find a setting' })
    expect(input).toHaveFocus()
    await user.type(input, 'opacity')
    const option = await screen.findByRole('option', { name: /Opacity|See-through|Transparen/ })
    expect(option).toHaveTextContent('Style › Effects')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Style' })).toHaveAttribute('aria-selected', 'true'))
    expect(screen.queryByTestId('setting-search')).toBeNull()
    const group = screen.getByTestId('style-group-text-effects')
    await waitFor(() => expect(group).toContainElement(document.activeElement as HTMLElement))
    // Only that group opened; the others are as they were.
    expect(within(screen.getByTestId('style-group-motion')).getByRole('button', { name: 'Animation' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('finds a group by another word; arrows move; Esc closes only the search', async () => {
    const { user } = setup('e_heading')
    await user.click(screen.getByRole('button', { name: 'Find a setting' }))
    await user.type(screen.getByRole('combobox', { name: 'Find a setting' }), 'margin')
    expect(await screen.findByRole('option', { name: /^Spacing/ })).toHaveTextContent('Style')
    await user.clear(screen.getByRole('combobox', { name: 'Find a setting' }))
    await user.type(screen.getByRole('combobox', { name: 'Find a setting' }), 'text')
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(1))
    expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{ArrowDown}')
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{ArrowUp}{ArrowUp}')
    expect(screen.getAllByRole('option').at(-1)).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{Escape}')
    expect(screen.queryByTestId('setting-search')).toBeNull()
    expect(screen.getByRole('button', { name: 'Find a setting' })).toHaveFocus()
    expect(screen.getByRole('tab', { name: 'Content' })).toHaveAttribute('aria-selected', 'true')
  })

  it('says when there is none, and in Easy mode that some are hidden', async () => {
    const { user } = setup('e_heading', { easy: true })
    await user.click(screen.getByRole('button', { name: 'Find a setting' }))
    await user.type(screen.getByRole('combobox', { name: 'Find a setting' }), 'opacity')
    expect(await screen.findByText('No setting here is called “opacity”.')).toBeInTheDocument()
    expect(screen.getByText(/Easy mode shows fewer settings/)).toBeInTheDocument()
  })

  it('still finds the settings of a locked item', async () => {
    const { user } = setup('e_heading', { locked: true })
    await user.click(screen.getByRole('button', { name: 'Find a setting' }))
    await user.type(screen.getByRole('combobox', { name: 'Find a setting' }), 'margin{Enter}')
    await waitFor(() => expect(screen.getByTestId('style-tab')).toBeVisible())
  })
})
