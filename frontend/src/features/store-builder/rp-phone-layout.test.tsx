import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { bn } from '@/i18n/bn'
import { en } from '@/i18n/en'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import type { BuilderContent, Column, Device } from '@/storefront/builder/types'
import { renderWithQuery } from '@/test/utils'
import { resizeColumns, rowWidths, setColumnWidth } from './column-resize'
import { DeviceColumnsField } from './inspector/form-kit'
import { Inspector, type ElementsMetadata } from './inspector'
import { sameWidthPlan } from './inspector/arrange'
import { widthAt } from './inspector/style-model'
import { PhoneStacksProvider, phoneStacksIn } from './phone-stacks'
import { findNode } from './tree'

/*
 * RP: the editor agrees with the store — on phones a column without a phone width takes the full
 * row (the header's phone layout keeps its row), and picture grids show at most 2 / 3 per row.
 */

const registry: ElementsMetadata = { types: [...ELEMENT_REGISTRY], limits: {}, enums: {} }
const columnsOf = (content: BuilderContent, id: string) => (findNode(content, id)!.node as { columns: Column[] }).columns

/** The sample with its story row side by side everywhere (no phone widths). */
function sideBySide(): BuilderContent {
  const content = cloneSample()
  for (const column of columnsOf(content, 's_story')) column.width = { base: 50, tablet: 50 }
  return content
}

describe('phone column widths (maths)', () => {
  it('no phone width: full row on phones; the header falls back to the wider device', () => {
    expect(widthAt({ base: 50 }, 'mobile')).toEqual({ value: 100, origin: { kind: 'default' } })
    expect(widthAt({ base: 50, tablet: 40 }, 'mobile', false)).toEqual({ value: 40, origin: { kind: 'inherited', from: 'tablet' } })
    expect(widthAt({ base: 50, mobile: 30 }, 'mobile')).toEqual({ value: 30, origin: { kind: 'here' } })
    // Tablet as before.
    expect(widthAt({ base: 50 }, 'tablet')).toEqual({ value: 50, origin: { kind: 'inherited', from: 'base' } })
    expect(phoneStacksIn('header')).toBe(false)
    expect(phoneStacksIn('footer')).toBe(true)
    expect(phoneStacksIn('page')).toBe(true)
  })

  it('stacked on phones: no divider to drag; a typed phone width sets that column only', () => {
    const content = sideBySide()
    expect(rowWidths(columnsOf(content, 's_story'), 'mobile')).toEqual([100, 100])
    expect(resizeColumns(content, 's_story', 0, 40, 'mobile')).toBe(content)
    const typed = setColumnWidth(content, 'c_story_text', 'mobile', 50)
    expect(columnsOf(typed, 's_story').map((c) => c.width.mobile)).toEqual([50, undefined])
  })

  it('the header keeps its row on phones: dragging and typing work on the inherited widths', () => {
    const content = sideBySide()
    expect(rowWidths(columnsOf(content, 's_story'), 'mobile', false)).toEqual([50, 50])
    expect(columnsOf(resizeColumns(content, 's_story', 0, 30, 'mobile', 0, false), 's_story').map((c) => c.width.mobile)).toEqual([30, 70])
    expect(columnsOf(setColumnWidth(content, 'c_story_text', 'mobile', 60, false), 's_story').map((c) => c.width.mobile)).toEqual([60, 40])
    const columns = columnsOf(content, 's_story')
    expect(sameWidthPlan(columns, 'mobile', null)).toEqual({ kind: 'columns', widths: [100, 100] })
    expect(sameWidthPlan(columns, 'mobile', null, false)).toEqual({ kind: 'columns', widths: [50, 50] })
  })
})

describe('the inspector shows the phone default', () => {
  function renderColumn(device: Device, phoneStacks = true) {
    const content = sideBySide()
    const node = findNode(content, 'c_story_text')!.node
    return renderWithQuery(
      <PhoneStacksProvider value={phoneStacks}>
        <Inspector content={content} node={node} document={{ id: 'd-1', title: 'Home', path: '/', published: null }} registry={registry} locales={['en']} errors={[]} device={device} onChange={() => {}} onCommand={() => {}} />
      </PhoneStacksProvider>,
    )
  }

  it('column info: full width on phones (auto); the header shows the tablet width', () => {
    const { unmount } = renderColumn('desktop')
    expect(within(screen.getByLabelText('Column width per device')).getByText('100 % (full width on phones, auto)')).toBeInTheDocument()
    unmount()
    renderColumn('desktop', false)
    expect(within(screen.getByLabelText('Column width per device')).getByText('50 % (as tablet)')).toBeInTheDocument()
  })

  it('the phone width field shows 100 with a plain hint; the header has no hint', async () => {
    const user = userEvent.setup()
    const { unmount } = renderColumn('mobile')
    await user.click(screen.getByRole('tab', { name: 'Style' }))
    expect(screen.getByLabelText('Column width on mobile')).toHaveValue('100')
    expect(screen.getByTestId('column-width-phone-auto')).toHaveTextContent('Full width on phones (auto)')
    unmount()
    renderColumn('mobile', false)
    await user.click(screen.getByRole('tab', { name: 'Style' }))
    expect(screen.getByLabelText('Column width on mobile')).toHaveValue('50')
    expect(screen.queryByTestId('column-width-phone-auto')).toBeNull()
  })

  it('picture grids: the phone choice says how many phones get', () => {
    renderWithQuery(<DeviceColumnsField label="People per row" noun="People" value={{ base: 4 }} base={{ min: 2, max: 4 }} phoneMax={2} onChange={() => {}} />)
    expect(screen.getByRole('combobox', { name: 'People per row on mobile' })).toHaveTextContent('Auto: 2 on phones')
  })

  it('new texts exist in Bangla', () => {
    for (const key of ['builderInspector.column.phoneAuto', 'builderInspector.form.phoneAuto', 'builderInspector.kit.phoneAuto'] as const) {
      expect(bn[key]).toBeTruthy()
      expect(bn[key]).not.toBe(en[key])
    }
  })
})
