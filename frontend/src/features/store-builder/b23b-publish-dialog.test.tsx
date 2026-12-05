import { render, screen } from '@testing-library/react'
import { PublishDialog } from './dialogs'
import type { PageCheck } from './use-page-check'

/* B23b: the publish dialog reads top to bottom — page check, then Now / Later, then the note. */

const check: PageCheck = {
  issues: [],
  counts: { errors: 0, warnings: 2, tips: 0, total: 2 },
  server: { status: 'done', issues: [] },
  runServer: async () => {},
}

describe('PublishDialog order (B23b)', () => {
  it('shows the page check first, then when it goes live, then the note', () => {
    render(<PublishDialog open onOpenChange={() => {}} pending={false} error={null} onPublish={() => {}} check={check} later={{ timeZone: 'Asia/Dhaka', current: null, onSchedule: () => {} }} />)
    const pageCheck = screen.getByTestId('publish-check')
    const when = screen.getByRole('group', { name: 'When should it go live?' })
    const note = screen.getByLabelText('Note (optional)')
    expect(pageCheck.compareDocumentPosition(when) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(when.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Page check' })).toBeInTheDocument()
  })
})
