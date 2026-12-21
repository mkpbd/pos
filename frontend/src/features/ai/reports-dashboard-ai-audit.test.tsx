import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { aiManager, askAnswer, customerInsights, insights } from '@/features/ai/test-data'
import { useSessionStore } from '@/stores/session-store'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** Module audit 9 (docs/audit/modules/reports-dashboard-ai-audit.md): RD-01, RD-02. */

beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))

const askCalls = (fetchMock: ReturnType<typeof mockApi>) =>
  fetchMock.mock.calls.filter(([input, init]) => String(input).startsWith('/api/v1/ai/ask') && init?.method === 'POST').length
const requests = (fetchMock: ReturnType<typeof mockApi>, path: string) =>
  fetchMock.mock.calls.map(([input]) => new URL(String(input), 'http://localhost')).filter((u) => u.pathname === `/api/v1${path}`)

describe('RD-01: the last Ask answer survives leaving the Ask tab', () => {
  it('shows the answer, question and branch again without asking the model again', async () => {
    const user = userEvent.setup()
    const fetchMock = mockApi({
      'GET /auth/me': ok(aiManager()),
      'POST /ai/ask': ok(askAnswer()),
      'GET /dashboard': ok({}),
    })
    const { router } = renderRoutes(routes, '/ai')

    await user.type(await screen.findByRole('textbox', { name: 'Your question' }), 'Best product last week?')
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    expect(await screen.findByTestId('ai-answer')).toBeInTheDocument()

    // Leave the page (as when following "Open full report") and come back with Back.
    await router.navigate('/dashboard')
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Your question' })).not.toBeInTheDocument())
    await router.navigate(-1)

    expect(await screen.findByTestId('ai-answer')).toHaveTextContent('Best product last week?')
    expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveValue('Best product last week?')
    expect(askCalls(fetchMock)).toBe(1)
  })

  it('forgets the remembered answer when a new question fails', async () => {
    const user = userEvent.setup()
    let calls = 0
    mockApi({
      'GET /auth/me': ok(aiManager()),
      'POST /ai/ask': () => (++calls === 1 ? ok(askAnswer()) : fail(422, 'VALIDATION_FAILED', 'The question is invalid.', { question: ['The question is invalid.'] })),
      'GET /ai/insights': ok(insights()),
    })
    const { router } = renderRoutes(routes, '/ai')

    const box = await screen.findByRole('textbox', { name: 'Your question' })
    await user.type(box, 'First question')
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    await screen.findByTestId('ai-answer')
    await user.clear(box)
    await user.type(box, 'Second question')
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    await waitFor(() => expect(screen.queryByTestId('ai-answer')).not.toBeInTheDocument())

    await router.navigate('/dashboard')
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Your question' })).not.toBeInTheDocument())
    await router.navigate(-1)
    await screen.findByRole('textbox', { name: 'Your question' })
    expect(screen.queryByTestId('ai-answer')).not.toBeInTheDocument()
  })
})

describe('RD-02: insights keep their period and branch in the URL', () => {
  it('business insights read period and branch from the URL and keep the other keys when changed', async () => {
    const user = userEvent.setup()
    const fetchMock = mockApi({ 'GET /auth/me': ok(aiManager()), 'GET /ai/insights': ok(insights()) })
    const { router } = renderRoutes(routes, '/ai?tab=business&insights.period=monthly&insights.branch=b-2')

    expect(await screen.findByRole('button', { name: 'Monthly' })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(requests(fetchMock, '/ai/insights').length).toBeGreaterThan(0))
    const first = requests(fetchMock, '/ai/insights')[0]!.searchParams
    expect(first.get('period')).toBe('monthly')
    expect(first.get('branch_id')).toBe('b-2')

    await user.click(screen.getByRole('button', { name: 'Daily' }))
    await waitFor(() => expect(router.state.location.search).not.toContain('insights.period'))
    const search = new URLSearchParams(router.state.location.search)
    expect(search.get('tab')).toBe('business')
    expect(search.get('insights.branch')).toBe('b-2')
  })

  it('ignores a branch the user does not have and an unknown period', async () => {
    const fetchMock = mockApi({ 'GET /auth/me': ok(aiManager()), 'GET /ai/insights': ok(insights()) })
    renderRoutes(routes, '/ai?tab=business&insights.period=weekly&insights.branch=b-zzz')

    expect(await screen.findByRole('button', { name: 'Daily' })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(requests(fetchMock, '/ai/insights').length).toBeGreaterThan(0))
    const first = requests(fetchMock, '/ai/insights')[0]!.searchParams
    expect(first.get('period')).toBe('daily')
    expect(first.get('branch_id')).toBeNull()
  })

  it('customer insights read the branch from the URL', async () => {
    const fetchMock = mockApi({ 'GET /auth/me': ok(aiManager()), 'GET /ai/customer-insights': ok(customerInsights()) })
    renderRoutes(routes, '/ai?tab=customers&customers.branch=b-1')

    await waitFor(() => expect(requests(fetchMock, '/ai/customer-insights').length).toBeGreaterThan(0))
    expect(requests(fetchMock, '/ai/customer-insights')[0]!.searchParams.get('branch_id')).toBe('b-1')
  })
})
