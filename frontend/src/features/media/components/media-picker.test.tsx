import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { useCan } from '@/features/auth/use-auth'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderWithQuery } from '@/test/utils'
import { MediaField, MediaPicker } from './media-picker'

const UUID = '0193a1b2-0000-7000-8000-000000000001'
const mango = { id: UUID, url: '/m/mango.jpg', srcset: '', width: 800, height: 800, alt: 'Mango', original_name: 'mango.jpg', mime_type: 'image/jpeg', size: 1, created_at: null }
const onePage = { pagination: { current_page: 1, per_page: 24, total: 1, last_page: 1 } }
const userWith = (permissions: string[]) => makeCurrentUser({ permissions })

/** Shows "ready" once the signed-in user (with storefront.view) has loaded. */
function Ready() {
  return useCan()('storefront.view') ? <p>ready</p> : null
}

describe('media picker permissions (AC0)', () => {
  it('lets an editor without media.manage choose from the library, but not upload or edit pictures', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    mockApi({ 'GET /auth/me': ok(userWith(['storefront.view', 'storefront.manage'])), 'GET /media': ok([mango], onePage) })
    renderWithQuery(<MediaPicker open onOpenChange={() => {}} title="Choose a picture" selected={[]} onConfirm={onConfirm} />)

    await user.click(await screen.findByRole('button', { name: 'Mango' }))
    expect(screen.queryByLabelText('Upload images')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit picture' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Use image' }))
    expect(onConfirm).toHaveBeenCalledWith([UUID])
  })

  it('offers uploads and editing with media.manage', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(userWith(['media.manage'])), 'GET /media': ok([mango], onePage) })
    renderWithQuery(<MediaPicker open onOpenChange={() => {}} title="Choose a picture" selected={[]} onConfirm={() => {}} />)

    await user.click(await screen.findByRole('button', { name: 'Mango' }))
    expect(screen.getByLabelText('Upload images')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Edit picture' })).toBeInTheDocument()
  })

  it('offers no Choose button to someone who may not browse the library, and asks the API nothing', async () => {
    const fetchMock = mockApi({ 'GET /auth/me': ok(userWith(['storefront.view'])) })
    renderWithQuery(
      <>
        <MediaField value={UUID} onChange={() => {}} title="Logo" />
        <Ready />
      </>,
    )

    expect(await screen.findByText('ready')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Change' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Choose' })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.map(([input]) => String(input)).filter((url) => url.includes('/media'))).toEqual([])
  })

  it('shows Choose to the editors that embed the picker', async () => {
    mockApi({ 'GET /auth/me': ok(userWith(['cms.manage'])) })
    renderWithQuery(<MediaField value={null} onChange={() => {}} title="Logo" />)

    expect(await screen.findByRole('button', { name: 'Choose' })).toBeInTheDocument()
  })
})
