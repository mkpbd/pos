import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { appPage } from '@/features/app-designs/registry'
import type { BuilderPage } from '@/storefront/builder/types'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/* U6, sixth group: designs of the store's settings pages that name, move and leave out what the pages mark. */

type Field = { id: string; label?: string; hidden?: boolean }
const design = (page: string, of: Record<string, Field[]>, parts = Object.keys(appPage(page)!.parts).filter((id) => id !== 'page')) =>
  ({
    document: { id: 'd', key: `app:${page}`, title: '', version: 1, source: 'published' },
    sections: [{ id: 's_1', type: 'section', props: {}, style: {}, columns: [{ id: 'c_1', width: { base: 100 }, elements: parts.map((id) => ({
      id: `e_${id}`, type: 'app_part', props: { part: `${page}:${id}`, fields: (of[id] ?? []).map((field) => ({ label: '', hidden: false, width: null, ...field })) }, style: {}, translations: {},
    })) }] }],
    media: {},
    data: {},
  }) as unknown as BuilderPage

const user = (page: string) => ok({ ...makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'shipping.manage'] }), ai_enabled: true, app_designs: { [page]: 1 } })
const EMPTY = ok([], { pagination: { current_page: 1, per_page: 20, total: 0, last_page: 1 } })

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=t'
})

describe('a design of the assistant page', () => {
  const page = 'storefront.assistant'
  const assistant = { enabled: true, name: 'Shop assistant', greeting: 'Hello!', daily_conversation_limit: 200, handoff: 'contact', translations: { bn: { greeting: 'হ্যালো' } } }

  function open(refuse?: Record<string, string[]>) {
    const sent: unknown[] = []
    const settings = { is_enabled: true, site_name: 'Green Basket', meta_description: null, fulfilment_store_id: null, whatsapp_number: null, updated_at: '2026-12-20T10:00:00Z', assistant }
    mockApi({
      'GET /auth/me': user(page),
      [`GET /app-designs/${page}`]: ok(design(page, { settings: [{ id: 'daily_conversation_limit', label: 'Chats a day' }, { id: 'greeting', hidden: true }, { id: 'greeting_bn', hidden: true }, { id: 'handoff', hidden: true }, { id: 'name', hidden: true }] }, ['settings', 'header', 'tabs', 'chats'])),
      'GET /storefront/settings': ok(settings),
      'PATCH /storefront/settings': (init) => {
        sent.push(JSON.parse(String(init.body)))
        return refuse ? fail(422, 'VALIDATION_FAILED', 'The given data was invalid.', refuse) : ok({ ...settings, updated_at: '2026-12-21T10:00:00Z' })
      },
      'GET /storefront/assistant/conversations': EMPTY,
    })
    renderRoutes(routes, '/storefront/assistant')
    return sent
  }

  it('leaves out the greeting and the summary; what is left out is sent as it was saved', async () => {
    const press = userEvent.setup()
    const sent = open()
    const daily = await screen.findByLabelText('Chats a day')
    expect(screen.queryByLabelText('Greeting')).toBeNull()
    expect(screen.queryByTestId('assistant-summary')).toBeNull()
    expect(screen.queryByText('What shoppers asked')).toBeNull()
    // The name may not be empty, so it stays whatever a design says.
    expect(screen.getByLabelText('Assistant name')).toHaveValue('Shop assistant')

    await press.clear(daily)
    await press.type(daily, '50')
    await press.click(screen.getByRole('button', { name: 'Save assistant settings' }))
    await waitFor(() => expect(sent).toEqual([{ assistant: { ...assistant, daily_conversation_limit: 50 } }]))
  })

  it('an input that is left out shows once the server refuses it, and stays while it is corrected', async () => {
    const press = userEvent.setup()
    open({ 'assistant.greeting': ['Shorter, please.'], 'assistant.handoff': ['Choose another.'] })
    await press.type(await screen.findByLabelText('Chats a day'), '0')
    await press.click(screen.getByRole('button', { name: 'Save assistant settings' }))
    const greeting = await screen.findByLabelText('Greeting')
    expect(greeting).toHaveAccessibleDescription('Shorter, please.')
    expect(screen.getByText('Choose another.')).toBeInTheDocument()
    await press.type(greeting, ' Hi')
    expect(screen.queryByText('Shorter, please.')).toBeNull()
    expect(screen.getByLabelText('Greeting')).toHaveValue('Hello! Hi')
  })
})

describe('a design of the shipping page', () => {
  const page = 'storefront.shipping'

  it('names and leaves out columns and buttons; the note about districts without delivery stays', async () => {
    const method = { id: 'sm-1', name: 'Home delivery', description: null, fee: '60.00', free_over: null, cod_allowed: true, cod_fee: '0.00', eta_min_days: 1, eta_max_days: 2, is_active: true, sort_order: 0 }
    mockApi({
      'GET /auth/me': user(page),
      [`GET /app-designs/${page}`]: ok(design(page, { zones: [
        { id: 'uncovered', hidden: true }, { id: 'delete_zone', hidden: true }, { id: 'areas' }, { id: 'edit_zone', label: 'Change' },
        { id: 'fee', label: 'Price', hidden: true }, { id: 'method' }, { id: 'cod', hidden: true }, { id: 'add_method', label: 'One more way' },
      ] })),
      'GET /shipping/zones': ok([{ id: 'z-1', name: 'Inside Dhaka', is_active: true, sort_order: 0, districts: [{ id: 26, name: 'Dhaka' }], methods: [method] }]),
      'GET /geography/districts': ok([{ id: 26, division_id: 3, name: 'Dhaka' }, { id: 47, division_id: 3, name: 'Gazipur' }]),
    })
    renderRoutes(routes, '/storefront/shipping')
    const table = await screen.findByRole('table', { name: 'Delivery methods in Inside Dhaka' })
    expect(within(table).getAllByRole('columnheader').map((head) => head.textContent)).toEqual(['Price', 'Method', 'Delivery time', 'Status', 'Actions'])
    expect(await screen.findByText(/1 district cannot order/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete Inside Dhaka' })).toBeNull()
    expect(screen.getByRole('button', { name: 'One more way' })).toBeInTheDocument()
    const [areas, change] = [screen.getByRole('button', { name: /^Areas/ }), screen.getByRole('button', { name: 'Change' })]
    expect(areas.compareDocumentPosition(change) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('a design of the menus page', () => {
  const page = 'storefront.menus'

  it('keeps the save buttons with the form of the menu, and what is needed to change it', async () => {
    const press = userEvent.setup()
    const menu = { id: 'm-1', name: 'Main menu', location: 'main', location_label: 'Main navigation', is_active: true, updated_at: null }
    const items = [{ id: 'i-1', type: 'custom', label: 'Fruit', url: '/fruit', target_id: null, open_in_new_tab: false, is_visible: true, is_mega: false, mega_columns: null, image_media_id: null, children: [] }]
    const sent: { items: { label: string }[] }[] = []
    mockApi({
      'GET /auth/me': user(page),
      [`GET /app-designs/${page}`]: ok(design(page, {
        locations: [{ id: 'create', hidden: true }],
        menu: [{ id: 'delete', hidden: true }, { id: 'name', hidden: true }, { id: 'undo', hidden: true }, { id: 'discard', label: 'Start over' }, { id: 'save', label: 'Keep it', hidden: true }],
      }, ['menu', 'locations', 'header'])),
      'GET /storefront/menus': ok([menu]),
      'GET /storefront/menus/m-1': ok({ ...menu, items }),
      'GET /storefront/link-targets': ok({ pages: [] }),
      'PUT /storefront/menus/m-1/items': (init) => {
        sent.push(JSON.parse(String(init.body)) as (typeof sent)[number])
        return ok({ ...menu, items: sent.at(-1)!.items })
      },
    })
    renderRoutes(routes, '/storefront/menus')
    const label = await screen.findByLabelText('Item 1 label')
    expect(screen.queryByRole('button', { name: 'Delete menu' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Create/ })).toBeNull()
    expect(screen.getByLabelText('Menu name')).toHaveValue('Main menu')

    await press.type(label, 's')
    expect(screen.getByRole('button', { name: 'Start over' })).toBeEnabled()
    await press.click(screen.getByRole('button', { name: 'Keep it' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]!.items.map((item) => item.label)).toEqual(['Fruits'])
  })
})

describe('a design of the homepage', () => {
  const page = 'storefront.homepage'

  it('leaves out buttons of every section; what the store shows now and the edit button stay', async () => {
    const section = (id: string, title: string) => ({ id, type: 'newsletter', type_label: 'Newsletter sign-up', title, subtitle: null, config: {}, banner_ids: [], is_enabled: true, starts_at: null, ends_at: null, state: 'live', sort_order: 0, updated_at: null })
    mockApi({
      'GET /auth/me': user(page),
      [`GET /app-designs/${page}`]: ok(design(page, { sections: [{ id: 'state', hidden: true }, { id: 'edit', hidden: true }, { id: 'copy', hidden: true }, { id: 'delete', hidden: true }, { id: 'move', hidden: true }, { id: 'add', label: 'One more' }] })),
      'GET /storefront/homepage-sections': ok([section('a', 'Join us'), section('b', 'Stay close')]),
      'GET /storefront/homepage-sections/types': ok([]),
    })
    renderRoutes(routes, '/storefront/homepage')
    const rows = within(await screen.findByRole('list', { name: 'Homepage sections' })).getAllByRole('listitem')
    for (const [i, name] of ['Join us', 'Stay close'].entries()) {
      const row = within(rows[i]!)
      expect(row.getByText('Live')).toBeInTheDocument()
      expect(row.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([`Edit ${name}`])
      expect(row.getByRole('switch', { name: `Show ${name}` })).toBeChecked()
    }
    expect(screen.getByRole('button', { name: 'One more' })).toBeInTheDocument()
  })
})
