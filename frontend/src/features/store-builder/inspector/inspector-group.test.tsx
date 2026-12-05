import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import { renderWithQuery } from '@/test/utils'
import { findNode } from '../tree'
import { Inspector, type ElementsMetadata } from './index'
import { FormGroup, InspectorGroup } from './inspector-group'

vi.mock('@/features/content/components/rich-text-editor', () => ({
  RichTextEditor: ({ id, label, value, onChange }: { id?: string; label: string; value: string; onChange: (html: string) => void }) => (
    <textarea id={id} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}))

const registry: ElementsMetadata = { types: [...ELEMENT_REGISTRY], limits: {}, enums: {} }

describe('B23b inspector groups', () => {
  it('collapse with aria-expanded and remember their state per group id for the session', async () => {
    const user = userEvent.setup()
    const view = render(<InspectorGroup id="style:spacing" title="Spacing" defaultOpen>field</InspectorGroup>)
    const toggle = screen.getByRole('button', { name: 'Spacing' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('field')).toBeNull()
    view.unmount()
    // Mounted again (another selection): still closed; another id keeps its own default.
    render(
      <>
        <InspectorGroup id="style:spacing" title="Spacing" defaultOpen>field</InspectorGroup>
        <InspectorGroup id="style:border" title="Border" defaultOpen>other</InspectorGroup>
      </>,
    )
    expect(screen.getByRole('button', { name: 'Spacing' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('button', { name: 'Border' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('a closed Content group opens when a field inside gets a problem', async () => {
    const user = userEvent.setup()
    const view = render(<FormGroup part="link" errors={{}} errorKeys={['link']}>link field</FormGroup>)
    await user.click(screen.getByRole('button', { name: 'Link' }))
    expect(screen.queryByText('link field')).toBeNull()
    view.rerender(<FormGroup part="link" errors={{ link: 'Choose a page.' }} errorKeys={['link']}>link field</FormGroup>)
    expect(screen.getByText('link field')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /problem/i })).toBeInTheDocument()
  })

  it('the Content tab is grouped and a closed group stays closed for the next element', async () => {
    const user = userEvent.setup()
    const content = cloneSample()
    const props = { content, document: { id: 'd-1', title: 'Home', path: '/', published: null }, registry, locales: ['en'], errors: [], onChange: () => undefined, onCommand: () => undefined }
    const view = renderWithQuery(<Inspector {...props} node={findNode(content, 'e_heading')!.node} />)
    expect(screen.getByTestId('form-group-content')).toBeInTheDocument()
    const link = within(screen.getByTestId('form-group-link'))
    await user.click(link.getByRole('button', { name: 'Link' }))
    expect(link.getByRole('button', { name: 'Link' })).toHaveAttribute('aria-expanded', 'false')
    view.unmount()
    renderWithQuery(<Inspector {...props} node={findNode(content, 'e_button')!.node} />)
    expect(within(screen.getByTestId('form-group-link')).getByRole('button', { name: 'Link' })).toHaveAttribute('aria-expanded', 'false')
    expect(within(screen.getByTestId('form-group-content')).getByRole('button', { name: 'Content' })).toHaveAttribute('aria-expanded', 'true')
  })
})
