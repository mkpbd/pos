import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { question, review, reviewModerator } from '@/features/reviews/test-data'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN3b: product reviews and shoppers' questions in Bangla; review texts, questions and answers are data. */

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError, success: vi.fn() }) }
})

const page = (total: number) => ({ pagination: { current_page: 1, per_page: 25, total, last_page: 1 } })

beforeEach(() => toastError.mockReset())
afterEach(() => resetAdminLocale())

describe('Reviews in Bangla (BN3b)', () => {
  it('moderates reviews in Bangla and shows a refused approval in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    const approved = review({ id: 'rv-2', status: 'approved', rating: 5, moderated_at: '2026-11-01T04:30:00Z', moderated_by_name: 'Karim', customer: { id: 'c-2', name: 'Nila Das', email: null } })
    mockApi({
      'GET /auth/me': ok(reviewModerator()),
      'GET /reviews': ok([review(), approved], page(2)),
      'POST /reviews/rv-1/approve': fail(409, 'CONFLICT', 'This review was changed.'),
    })
    renderRoutes(routes, '/reviews?status=all')

    expect(await screen.findByRole('heading', { name: 'রিভিউ' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'অপেক্ষমাণ' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'সব' })).toHaveAttribute('aria-selected', 'true')
    const card = await screen.findByRole('listitem', { name: 'Pran Mango Juice 1L-এর রিভিউ, লিখেছেন Ayesha Rahman' })
    expect(within(card).getAllByRole('img', { name: '5-এর মধ্যে 4 স্টার' }).length).toBeGreaterThan(0)
    expect(within(card).getByText('যাচাই করা কেনাকাটা')).toBeInTheDocument()
    expect(screen.getByTestId('review-moderation')).toHaveTextContent('অনুমোদিত — Karim')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(within(card).getByRole('button', { name: 'অনুমোদন দিন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.CONFLICT']))

    await user.click(within(card).getByRole('button', { name: 'নামঞ্জুর' }))
    const dialog = await screen.findByRole('dialog', { name: 'এই রিভিউটি নামঞ্জুর করবেন?' })
    expect(within(dialog).getByLabelText('কারণ (ঐচ্ছিক)')).toBeInTheDocument()
    expect(englishLeftovers(screenText(dialog))).toEqual([])
  })

  it('lists questions to answer in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    const bangla = question({ id: 'q-2', name: 'Sumi', question: 'এটা কি টাটকা?', locale: 'bn', answer: 'হ্যাঁ।', status: 'published', answered_at: '2026-11-11T04:30:00Z', answered_by_name: 'Karim' })
    mockApi({
      'GET /auth/me': ok(reviewModerator()),
      'GET /reviews/questions': ok([question(), bangla], { ...page(2), pending_count: 1 }),
    })
    renderRoutes(routes, '/reviews/questions')

    expect(await screen.findByRole('tab', { name: 'উত্তর দিতে হবে (1টি অপেক্ষায়)' })).toBeInTheDocument()
    const card = screen.getByRole('listitem', { name: 'Pran Mango Juice 1L নিয়ে Rina Akter-এর প্রশ্ন' })
    expect(within(card).getByText('নতুন প্রশ্ন')).toBeInTheDocument()
    const answered = screen.getByRole('listitem', { name: 'Pran Mango Juice 1L নিয়ে Sumi-এর প্রশ্ন' })
    expect(answered).toHaveTextContent('বাংলা ভাষায় প্রশ্ন')
    expect(within(answered).getByTestId('question-answer')).toHaveTextContent('উত্তর দিয়েছেন — Karim')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(within(card).getByRole('button', { name: 'উত্তর দিন' }))
    await user.click(within(card).getByRole('button', { name: 'উত্তর প্রকাশ করুন' }))
    expect(await within(card).findByText('আগে উত্তর লিখুন।')).toBeInTheDocument()
  })
})
