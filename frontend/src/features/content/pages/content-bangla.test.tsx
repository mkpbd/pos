import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { BlogCategory, BlogPost, FaqItem } from '@/features/content/api'
import type { FormSubmission, FormSummary } from '@/features/content/forms-api'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/**
 * BN3b: Content in Bangla — blog, FAQ and form submissions. Titles, categories, questions and
 * submitted answers are data; the fixtures keep them free of English UI words.
 */

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError, success: vi.fn(), message: vi.fn(), warning: vi.fn() }) }
})

const editor = () => makeCurrentUser({ permissions: ['cms.manage', 'forms.view', 'forms.manage', 'media.manage'] })
const paged = (items: unknown[], meta: Record<string, unknown> = {}) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 }, ...meta })

const categories: BlogCategory[] = [{ id: 'bc-1', name: 'Recipes', slug: 'recipes', description: null, sort_order: 0, post_count: 3 }]
const post = (overrides: Partial<BlogPost> = {}): BlogPost => ({
  id: 'bp-1', slug: 'five-eid-desserts', title: 'Five Eid desserts', excerpt: null, status: 'published', state: 'published', published_at: '2026-10-20T04:00:00+00:00',
  category: { id: 'bc-1', name: 'Recipes', slug: 'recipes' }, category_id: 'bc-1', author: { id: 'u-1', name: 'Nadia Rahman' }, cover_media_id: null, cover: null,
  reading_minutes: 3, updated_at: '2026-10-20T04:00:00+00:00', body_html: '<p>Hello</p>', seo_title: null, seo_description: null, ...overrides,
})

afterEach(() => resetAdminLocale())

describe('Content in Bangla (BN3b)', () => {
  it('shows the blog in Bangla, and a category a menu links to in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(editor()),
      'GET /cms/blog-categories': ok(categories),
      'GET /cms/blog-posts': paged(
        [post(), post({ id: 'bp-2', slug: 'winter', title: 'Winter treats', state: 'scheduled' }), post({ id: 'bp-3', slug: 'shop-diary', title: 'Shop diary', status: 'draft', state: 'draft', category: null, category_id: null, published_at: null })],
        { status_counts: { all: 3, published: 1, scheduled: 1, draft: 1 } },
      ),
      'DELETE /cms/blog-categories/bc-1': fail(422, 'IN_USE', 'The main menu still links to this category. Remove the link first.'),
    })
    renderRoutes(routes, '/content/blog')

    expect(await screen.findByRole('heading', { name: 'কনটেন্ট' })).toBeInTheDocument()
    const table = await screen.findByRole('table')
    expect(within(table).getByText('Five Eid desserts')).toBeInTheDocument()
    expect(within(table).getByText('প্রকাশিত')).toBeInTheDocument()
    expect(within(table).getByText('শিডিউল করা')).toBeInTheDocument()
    expect(within(table).getByText('ক্যাটাগরি ছাড়া')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'খসড়া (1)' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'নতুন পোস্ট' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'ক্যাটাগরি' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'ব্লগের ক্যাটাগরি' })).toBeInTheDocument()
    expect(within(dialog).getByText(/3টি পোস্ট/)).toBeInTheDocument()
    // The category address (/blog/category/…) is a store path, not a UI word.
    expect(englishLeftovers(screenText(dialog).replace(/\/blog\/category\/\S+/g, ''))).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'Recipes মুছুন' }))
    const confirm = await screen.findByRole('alertdialog')
    await user.click(within(confirm).getByRole('button', { name: 'ক্যাটাগরি মুছুন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['content.blog.inUse.category']))
  })

  it('shows the FAQ in Bangla, and a refused reorder in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    const items: FaqItem[] = [
      { id: 'f-1', group: 'Delivery', question: 'How fast?', answer_html: '<p>Same day</p>', is_active: true, sort_order: 0 },
      { id: 'f-2', group: null, question: 'Sizes?', answer_html: '<p>S to XL</p>', is_active: false, sort_order: 1 },
    ]
    mockApi({
      'GET /auth/me': ok(editor()),
      'GET /cms/faq': ok(items),
      'PUT /cms/faq/order': fail(422, 'ORDER_MISMATCH', 'Send every FAQ entry exactly once. Reload the list and try again.'),
    })
    renderRoutes(routes, '/content/faq')

    const list = await screen.findByRole('list', { name: 'FAQ এন্ট্রি' })
    expect(within(list).getAllByRole('listitem')[1]).toHaveTextContent('লুকানো')
    expect(screen.getByText('সচরাচর জিজ্ঞাসা')).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
    await user.click(screen.getByRole('button', { name: '"How fast?" নিচে নিন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.ORDER_MISMATCH']))
  })

  it('shows form submissions in Bangla', async () => {
    await setAdminLocale('bn')
    const forms: FormSummary[] = [{ document_id: 'd-1', element_id: 'el-1', title: 'যোগাযোগ', document_title: 'যোগাযোগ পেজ', document_kind: 'page', total: 2, new: 1, last_submitted_at: null }]
    const submission: FormSubmission = {
      id: 'fs-1', document_id: 'd-1', element_id: 'el-1', form_title: 'যোগাযোগ', document_title: 'যোগাযোগ পেজ',
      fields: [{ id: 'f-1', label: 'পুরো নাম', kind: 'text' }, { id: 'f-2', label: 'সাইজ জানাবেন', kind: 'checkbox' }],
      values: { 'f-1': 'Ayesha Rahman', 'f-2': true }, reply_to: 'ayesha@example.com', locale: 'bn', page_path: '/pages/contact', status: 'new',
      read_at: null, read_by: null, created_at: '2026-11-10T05:00:00Z',
    }
    mockApi({
      'GET /auth/me': ok(editor()),
      'GET /forms': ok(forms),
      'GET /forms/submissions': paged([submission], { status_counts: { new: 1, read: 0, archived: 0 } }),
      'GET /forms/submissions/fs-1': ok(submission),
    })
    const user = userEvent.setup()
    renderRoutes(routes, '/content/forms')

    const table = await screen.findByRole('table', { name: 'ফর্ম জমা' })
    expect(within(table).getByRole('link', { name: 'পুরো নাম: Ayesha Rahman · সাইজ জানাবেন: হ্যাঁ' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'নতুন (1)' })).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'ফর্ম' })).getByRole('button', { name: /যোগাযোগ/ })).toHaveTextContent('1টি নতুন · মোট 2টি')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(within(table).getByRole('link'))
    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByText('উত্তর দেওয়ার ঠিকানা')).toBeInTheDocument()
    expect(within(sheet).getByText('বাংলা')).toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'পড়া হয়েছে চিহ্নিত করুন' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(sheet))).toEqual([])
  })
})
