import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { ExportMenu } from '@/components/common/export-menu'
import { exportErrorMessage } from '@/features/exports/errors'
import { notificationLines } from '@/features/notifications/target'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { ApiError } from '@/lib/api/client'
import { englishLeftovers } from '@/test/english-leftovers'
import { renderWithQuery } from '@/test/utils'

/** BN3a: the Export menu's list names and export failures, and the notification detail lines, in Bangla. */

afterEach(() => resetAdminLocale())

describe('Exports and notifications in Bangla (BN3a)', () => {
  it('names the list in the Export menu by its key', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    renderWithQuery(<ExportMenu list="auditLog" />)

    await user.click(screen.getByRole('button', { name: bn['common.export.export'] }))
    expect(await screen.findByText('অডিট লগ — মিলে যাওয়া সব সারি')).toBeInTheDocument()
  })

  it('explains failed exports in Bangla (English stays as before)', async () => {
    const tooLarge = new ApiError(422, 'EXPORT_TOO_LARGE', 'Too large.', { rows: 25000, limit: 20000 })
    expect(exportErrorMessage(tooLarge, 'pdf')).toBe('This list has 25,000 rows. PDF exports are limited to 20,000 rows — narrow the filters and try again.')

    await setAdminLocale('bn')
    expect(exportErrorMessage(tooLarge, 'pdf')).toBe('এই তালিকায় 25,000টি সারি আছে। PDF এক্সপোর্টে সর্বোচ্চ 20,000টি সারি নেওয়া যায় — বাছাই ছোট করে আবার চেষ্টা করুন।')
    expect(exportErrorMessage(new ApiError(503, 'PDF_UNAVAILABLE', 'PDF export is not available.'), 'pdf')).toBe(bn['exports.error.pdf'])
    expect(exportErrorMessage(new ApiError(403, 'FORBIDDEN', 'This action is unauthorized.'), 'xlsx')).toBe(bn['exports.error.forbidden'])
    expect(englishLeftovers(exportErrorMessage(new Error('boom'), 'csv'))).toEqual([])
  })

  it('writes the extra lines of alerts in Bangla; product names stay as they are', async () => {
    const data = { items: [{ product: 'Yogurt 500g', batch: 'B-17', expires_on: '2026-12-01', quantity: '12.000' }], top_products: [] }
    expect(notificationLines(data)).toEqual(['Yogurt 500g · batch B-17 · expires 2026-12-01 · qty 12'])

    await setAdminLocale('bn')
    expect(notificationLines(data)).toEqual(['Yogurt 500g · ব্যাচ B-17 · মেয়াদ 2026-12-01 · পরিমাণ 12'])
    expect(notificationLines({ top_products: [{ name: 'Mango Juice 1L' }] })).toEqual(['সেরা বিক্রীত: Mango Juice 1L'])
  })
})
