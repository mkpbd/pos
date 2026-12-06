import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { CheckPanel } from './check-panel'
import { checkCounts, type PageCheckIssue } from './page-check'
import type { PageCheck } from './use-page-check'

const issue: PageCheckIssue = {
  key: 'sample_text:e1:text',
  code: 'sample_text',
  severity: 'warning',
  message: 'This heading still shows the sample text “Your heading”. Write your own, or hide it.',
  node_id: 'e1',
  field: 'text',
  source: 'client',
  fix: { kind: 'focus', label: 'Edit', node_id: 'e1', tab: 'content', field: 'text' },
  more: [{ kind: 'apply', label: 'Hide', node_id: 'e1', action: { type: 'hide' } }],
  publish: true,
}

describe('B24b Check page panel: more than one fix', () => {
  it('shows Edit and Hide; each runs its own fix', async () => {
    const onFix = vi.fn()
    const check: PageCheck = { issues: [issue], counts: checkCounts([issue]), server: { status: 'done', issues: [] }, runServer: vi.fn(async () => {}) }
    render(<CheckPanel check={check} labelOf={() => 'Heading'} onShow={vi.fn()} onFix={onFix} onClose={vi.fn()} />)
    const row = screen.getByTestId('check-issue-sample_text')
    await userEvent.click(within(row).getByRole('button', { name: /^Edit:/ }))
    expect(onFix).toHaveBeenLastCalledWith(issue)
    await userEvent.click(within(row).getByRole('button', { name: /^Hide:/ }))
    expect(onFix).toHaveBeenLastCalledWith(issue, issue.more![0])
  })
})
