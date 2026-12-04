import { useState } from 'react'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BanglaInput, BanglaTranslations } from '@/features/translations/components/bangla-translations'
import { handleTranslatedFormError, translationsSchema, validateBn, type BnValues, type TranslationField } from '@/features/translations/translations'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { ApiError } from '@/lib/api/client'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { renderWithQuery } from '@/test/utils'

/** BN3b: the shared "বাংলা" section of content editors in Bangla (the English base texts are data). */

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError, success: vi.fn() }) }
})

const FIELDS: TranslationField[] = [
  { name: 'title', label: 'শিরোনাম', base: 'About us', max: 20 },
  { name: 'excerpt', label: 'সারাংশ', base: '', kind: 'textarea', max: 50 },
]

function Harness() {
  const [value, setValue] = useState<BnValues>({ title: 'আমাদের কথা', excerpt: '' })
  return (
    <main>
      <BanglaTranslations fields={FIELDS} value={value} onChange={setValue} />
      <BanglaInput label="মেনু আইটেম 1 (বাংলায়)" base="Home" value="" onChange={() => undefined} />
    </main>
  )
}

afterEach(() => resetAdminLocale())

describe('The Bangla section in Bangla (BN3b)', () => {
  it('shows its chrome, labels, hints and checks in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    renderWithQuery(<Harness />)

    const toggle = screen.getByRole('button', { name: /বাংলা অনুবাদ/ })
    expect(toggle).toHaveTextContent('2টির মধ্যে 1টি অনুবাদ হয়েছে')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByLabelText('শিরোনাম (বাংলায়)')).toHaveValue('আমাদের কথা')
    expect(screen.getByText(/0\/50 · এখনো ইংরেজি লেখা নেই।/)).toBeInTheDocument()
    expect(screen.getByText(/যে ক্রেতারা দোকানের ভাষা/)).toHaveTextContent('যে ক্রেতারা দোকানের ভাষা বাংলা করে নেন, তাঁদের এটি দেখানো হয়। কোনো ঘর খালি রাখলে ইংরেজি লেখাটি দেখানো হবে।')
    expect(screen.getByRole('textbox', { name: 'মেনু আইটেম 1 (বাংলায়)' })).toHaveAttribute('title', 'মেনু আইটেম 1 (বাংলায়). কোনো ঘর খালি রাখলে ইংরেজি লেখাটি দেখানো হবে।')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(toggle)
    expect(screen.getByRole('button', { name: /বাংলা অনুবাদ/ })).toHaveAttribute('aria-expanded', 'false')

    expect(validateBn({ title: 'ক'.repeat(21) }, FIELDS)).toEqual({ 'translations.bn.title': 'সর্বোচ্চ 20 অক্ষর।' })
    const parsed = translationsSchema(FIELDS).safeParse({ bn: { title: 'ক'.repeat(21), excerpt: '' } })
    expect(parsed.success ? null : parsed.error.issues[0]?.message).toBe('সর্বোচ্চ 20 অক্ষর।')
  })

  it('shows a refused Bangla field from the server with a Bangla toast', async () => {
    await setAdminLocale('bn')
    const setError = vi.fn()
    handleTranslatedFormError(new ApiError(422, 'VALIDATION_FAILED', 'Invalid.', { 'translations.bn.title': ['শিরোনাম খুব বড়।'] }), setError, ['title'])
    expect(setError).toHaveBeenCalledWith('translations.bn.title', { type: 'server', message: 'শিরোনাম খুব বড়।' }, { shouldFocus: false })
    expect(toastError).toHaveBeenCalledWith('চিহ্নিত বাংলা ঘরগুলো ঠিক করুন।')
  })
})
