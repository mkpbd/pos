import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { FoldCard, FoldTitle } from '@/components/common/fold-card'
import { JumpNav } from '@/components/common/jump-nav'
import { CardContent, CardHeader } from '@/components/ui/card'
import { useFolds } from '@/lib/folds'

function Page({ readOnly = false }) {
  return (
    <fieldset disabled={readOnly}>
      <FoldCard id="part-fonts">
        <CardHeader><FoldTitle>Fonts</FoldTitle></CardHeader>
        <CardContent><input aria-label="Heading font" /></CardContent>
      </FoldCard>
    </fieldset>
  )
}

describe('FoldCard (folded on phones)', () => {
  it('opens and closes by tap and by keyboard, and stays open for the session', async () => {
    useFolds.setState({ open: {} })
    const user = userEvent.setup()
    const { unmount } = render(<Page />)
    const toggle = screen.getByRole('button', { name: 'Fonts' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    // Folding is CSS only: the fields stay in the form.
    expect(screen.getByLabelText('Heading font')).toBeInTheDocument()

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await user.keyboard('{Enter}')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await user.keyboard(' ')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')

    unmount()
    render(<Page />)
    expect(screen.getByRole('button', { name: 'Fonts' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('also opens in a read-only form, whose fieldset disables its buttons', () => {
    useFolds.setState({ open: {} })
    render(<Page readOnly />)
    const toggle = screen.getByRole('button', { name: 'Fonts' })
    // fireEvent: user-event does not click anything inside a disabled fieldset; browsers do.
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
  })

  it('is opened by the page menu', async () => {
    useFolds.setState({ open: {} })
    const user = userEvent.setup()
    render(<><JumpNav label="Parts" sections={[{ id: 'part-fonts', label: 'Go to fonts' }]} /><Page /></>)
    await user.click(screen.getByRole('button', { name: 'Go to fonts' }))
    expect(screen.getByRole('button', { name: 'Fonts' })).toHaveAttribute('aria-expanded', 'true')
  })
})
