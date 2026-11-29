import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, ok } from '@/test/utils'
import { PhonePreviewDialog } from './phone-preview'

/* B22c §4: "Preview on your phone" — a share link to the draft with a QR code, Copy and "Stop all links". */

const LINK = { url: 'https://shop.test/?preview_token=abc123', expires_at: '2026-11-30T08:00:00Z' }
const CREATE = 'POST /storefront/builder/documents/doc-1/preview-link'
const REVOKE = 'DELETE /storefront/builder/documents/doc-1/preview-links'
// The server answers 201 on create and 200 `{revoked}` on revoke.
const created = { ...ok(LINK), status: 201 }

describe('Preview on your phone', () => {
  it('makes a link on open and shows its QR code, the link and when it ends', async () => {
    const fetch = mockApi({ [CREATE]: created })
    render(<PhonePreviewDialog documentId="doc-1" onClose={() => {}} />)
    expect(screen.getByRole('status')).toHaveTextContent('Making a link')
    expect(await screen.findByRole('img', { name: 'QR code of the preview link' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Preview link' })).toHaveValue(LINK.url)
    expect(screen.getByTestId('phone-preview-expiry')).toHaveTextContent(/Works until .*2026/)
    expect(screen.getByText(/Anyone with the link can see this draft for 24 hours/)).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('copies the link', async () => {
    mockApi({ [CREATE]: created })
    const user = userEvent.setup()
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<PhonePreviewDialog documentId="doc-1" onClose={() => {}} />)
    await user.click(await screen.findByRole('button', { name: 'Copy' }))
    expect(write).toHaveBeenCalledWith(LINK.url)
  })

  it('"Stop all links" revokes them and offers a new one', async () => {
    let revoked = 0
    mockApi({
      [CREATE]: created,
      [REVOKE]: () => {
        revoked += 1
        return ok({ revoked: 2 })
      },
    })
    const user = userEvent.setup()
    render(<PhonePreviewDialog documentId="doc-1" onClose={() => {}} />)
    await user.click(await screen.findByRole('button', { name: 'Stop all links' }))
    expect(await screen.findByText(/All preview links of this page are stopped/)).toBeInTheDocument()
    expect(revoked).toBe(1)
    expect(screen.queryByTestId('qr-code')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'New link' }))
    expect(await screen.findByTestId('qr-code')).toBeInTheDocument()
  })

  it('shows the server’s error and tries again', async () => {
    let calls = 0
    mockApi({
      [CREATE]: () => {
        calls += 1
        return calls === 1 ? fail(403, 'FORBIDDEN', 'You can’t change this page.') : created
      },
    })
    const user = userEvent.setup()
    render(<PhonePreviewDialog documentId="doc-1" onClose={() => {}} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('You can’t change this page.')
    expect(screen.queryByTestId('qr-code')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.getByTestId('qr-code')).toBeInTheDocument())
  })

  it('a document with no place on the store gets a readable message', async () => {
    mockApi({ [CREATE]: fail(422, 'PREVIEW_UNAVAILABLE', 'PREVIEW_UNAVAILABLE') })
    render(<PhonePreviewDialog documentId="doc-1" onClose={() => {}} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('can’t be opened on the store yet')
  })

  it('a failed revoke keeps the link and says so', async () => {
    mockApi({ [CREATE]: created, [REVOKE]: fail(500, 'SERVER_ERROR', 'Something went wrong.') })
    const user = userEvent.setup()
    render(<PhonePreviewDialog documentId="doc-1" onClose={() => {}} />)
    await user.click(await screen.findByRole('button', { name: 'Stop all links' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong.')
    expect(screen.getByTestId('qr-code')).toBeInTheDocument()
  })
})
