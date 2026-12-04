import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { MediaItem } from '@/features/media/api'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN3b: the media library and the picture editor in Bangla. File names and alt texts are data. */

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError, success: vi.fn(), message: vi.fn(), warning: vi.fn() }) }
})

const item: MediaItem = {
  id: 'm-1', url: '/storage/media/o-1/m-1.png', srcset: '/storage/media/o-1/m-1-320.webp 320w', width: 1600, height: 900, alt: null,
  original_name: 'hero.png', mime_type: 'image/png', size: 345_000, created_at: null, focal: { x: 40, y: 30 },
}

afterEach(() => resetAdminLocale())

describe('Media library in Bangla (BN3b)', () => {
  it('shows the library and the picture editor in Bangla, and a refused delete in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['media.manage'] })),
      'GET /media': ok([item], { pagination: { current_page: 1, per_page: 24, total: 1, last_page: 1 } }),
      'DELETE /media/m-1': fail(422, 'IN_USE', 'This image is still in use and cannot be deleted.'),
    })
    renderRoutes(routes, '/media')

    expect(await screen.findByRole('heading', { name: 'মিডিয়া লাইব্রেরি' })).toBeInTheDocument()
    expect(await screen.findByText('hero.png')).toBeInTheDocument()
    expect(screen.getByText('Alt টেক্সট নেই')).toBeInTheDocument()
    expect(screen.getByText('ফোকাল পয়েন্ট দেওয়া আছে')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'ফাইল বাছুন' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'hero.png ছবিটি এডিট করুন' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'ছবি এডিট করুন' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'বর্গ 1:1' })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('tab', { name: 'ঘোরানো ও উল্টানো' }))
    await user.click(within(dialog).getByRole('button', { name: 'ডানে ঘোরান' }))
    expect(within(dialog).getByText('ফলাফল: 900×1600 px')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'কপি সেভ করুন' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(dialog))).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'বাতিল' }))

    await user.click(screen.getByRole('button', { name: 'hero.png মুছুন' }))
    const confirm = await screen.findByRole('alertdialog')
    expect(within(confirm).getByText('hero.png মুছবেন?')).toBeInTheDocument()
    await user.click(within(confirm).getByRole('button', { name: 'মুছুন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.IN_USE']))
  })
})
