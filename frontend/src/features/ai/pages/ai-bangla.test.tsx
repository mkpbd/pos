import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { SEGMENT_INFO } from '@/features/ai/api'
import { AiSettingsCard } from '@/features/ai/components/ai-settings-card'
import { aiManager, customerInsights, insights } from '@/features/ai/test-data'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { useSessionStore } from '@/stores/session-store'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/**
 * BN3a: AI Insights in Bangla — the tabs, insight figures, customer segments (named by key from the
 * server's English), Ask and the AI settings card. The assistant's own text (narratives, answers,
 * suggestions) is data and stays as written; the fixtures keep it free of English UI words.
 */

const manager = () => aiManager({ permissions: ['branches.view', 'reports.view', 'ai.ask', 'ai.insights', 'ai.manage', 'purchases.view'] })

beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))
afterEach(() => resetAdminLocale())

describe('AI Insights in Bangla (BN3a)', () => {
  it('shows business insights in Bangla, with KPI and signal labels by key', async () => {
    await setAdminLocale('bn')
    mockApi({ 'GET /auth/me': ok(manager()), 'GET /ai/insights': ok(insights({ narrative: 'Rice did well yesterday.' })) })
    renderRoutes(routes, '/ai?tab=business')

    expect(await screen.findByRole('heading', { name: 'AI বিশ্লেষণ' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'ব্যবসার বিশ্লেষণ' })).toBeInTheDocument()
    expect(within(await screen.findByTestId('insight-kpi-net_sales')).getByRole('heading', { name: 'নিট বিক্রি' })).toBeInTheDocument()
    expect(screen.getByTestId('insight-kpi-net_sales')).toHaveTextContent('৳12,000.00')
    expect(screen.getByText('মোট মার্জিন 5.50 পয়েন্ট কমেছে')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'দৈনিক' })).toHaveAttribute('title', 'গতকাল, তার আগের দিনের সাথে তুলনা')
    expect(screen.getByRole('table', { name: 'ঘাটতির ঝুঁকি' })).toHaveTextContent('1.6 দিন')
    expect(screen.getByText('অস্বাভাবিক বেশি')).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('names customer segments in Bangla and leaves names and suggestions as sent', async () => {
    await setAdminLocale('bn')
    const data = customerInsights({ suggestions: [{ segment: 'at_risk', code: 'remind', customers: 4, message: 'Remind 4 at-risk shoppers of their rewards.' }] })
    // The server's own English names and descriptions; the screen words them by segment key.
    for (const s of data.segments) Object.assign(s, SEGMENT_INFO[s.segment])
    mockApi({ 'GET /auth/me': ok(manager()), 'GET /ai/customer-insights': ok(data) })
    renderRoutes(routes, '/ai?tab=customers')

    expect(await screen.findByRole('heading', { name: 'কাস্টমার সেগমেন্ট' })).toBeInTheDocument()
    expect(within(screen.getByTestId('segment-champions')).getByRole('heading', { name: 'সেরা কাস্টমার' })).toBeInTheDocument()
    expect(screen.getByTestId('segment-champions')).toHaveTextContent('সম্প্রতি কিনেছেন, ঘন ঘন কেনেন এবং সবচেয়ে বেশি খরচ করেন।')
    expect(within(screen.getByTestId('segment-at_risk')).getByRole('heading', { name: 'হারানোর ঝুঁকিতে' })).toBeInTheDocument()
    expect(screen.getByTestId('loyalty-suggestions')).toHaveTextContent('Remind 4 at-risk shoppers of their rewards.')
    expect(screen.getByTestId('loyalty-suggestions')).toHaveTextContent('হারানোর ঝুঁকিতে · 4 জন কাস্টমার')
    expect(screen.getByRole('table', { name: 'সেগমেন্ট অনুযায়ী সেরা কাস্টমার' })).toHaveTextContent('Ayesha Rahman')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('asks in Bangla and shows a used-up AI budget in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'POST /ai/ask': fail(429, 'AI_BUDGET_EXCEEDED', 'The monthly AI token budget of this organization is used up.'),
    })
    renderRoutes(routes, '/ai')

    const box = await screen.findByRole('textbox', { name: 'আপনার প্রশ্ন' })
    expect(box).toHaveAttribute('placeholder', bn['ai.ask.placeholder'])
    expect(screen.getByRole('button', { name: 'এই মাসের বিক্রি গত মাসের তুলনায় কেমন?' })).toBeInTheDocument()
    // The last suggestion is in the other language: questions work in either.
    expect(screen.getByRole('button', { name: 'What were my best-selling products last week?' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'জিজ্ঞাসা করুন' }))
    expect(screen.getByText('আগে একটি প্রশ্ন লিখুন।')).toBeInTheDocument()

    await user.type(box, 'গত সপ্তাহে সেরা পণ্য কোনটি?')
    await user.click(screen.getByRole('button', { name: 'জিজ্ঞাসা করুন' }))
    const alert = await screen.findByTestId('ai-error-budget')
    expect(alert).toHaveTextContent(bn['ai.error.budget.title'])
    expect(within(alert).getByRole('link', { name: 'AI সেটিংস খুলুন' })).toHaveAttribute('href', '/organization#ai-settings')
    expect(englishLeftovers(screenText(alert))).toEqual([])
  })

  it('shows the AI settings card and this month’s usage in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /ai/settings': ok({ enabled: true, app_enabled: true, provider_configured: true, effective_enabled: true, monthly_token_budget: null, default_monthly_token_budget: 2000000, data_sharing_level: 'aggregates' }),
      'GET /ai/usage': ok({ month: '2026-11', budget: 2000000, input_tokens: 400000, output_tokens: 100000, used_tokens: 500000, requests: 14, by_feature: [{ feature: 'ask', requests: 10, tokens: 420000 }, { feature: 'explain_reorder', requests: 4, tokens: 80000 }] }),
    })
    renderRoutes([{ path: '/', element: <AiSettingsCard /> }], '/')

    expect(await screen.findByRole('heading', { name: 'AI সহকারী' })).toBeInTheDocument()
    const table = await screen.findByRole('table', { name: 'ফিচার অনুযায়ী AI ব্যবহার' })
    expect(within(table).getByRole('cell', { name: 'AI-কে প্রশ্ন' })).toBeInTheDocument()
    expect(within(table).getByRole('cell', { name: 'রিঅর্ডার ব্যাখ্যা' })).toBeInTheDocument()
    expect(screen.getByText(/এই মাসের বাজেটের 25% ব্যবহৃত/)).toBeInTheDocument()
    const card = screen.getByRole('heading', { name: 'AI সহকারী' }).closest('[data-slot=card]') as HTMLElement
    expect(englishLeftovers(screenText(card))).toEqual([])

    await user.type(screen.getByLabelText('মাসিক টোকেন বাজেট'), '1.5')
    await user.click(screen.getByRole('button', { name: 'AI সেটিংস সেভ করুন' }))
    expect(await screen.findByText(/টোকেনের একটি পূর্ণ সংখ্যা লিখুন/)).toBeInTheDocument()
  })
})
