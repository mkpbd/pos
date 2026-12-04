import { translate } from '@/i18n/use-i18n'

/** Searchable record lists (by param entity) behind the product / customer / supplier / cashier report filters. */

export type Hit = { id: string; name: string; hint: string | null }

export type EntitySource = {
  /** Permission needed to search the list endpoint (mirrors its route guard). */
  permission: string
  list: string
  detail: (id: string) => string
  /** BN3a: texts in the current language. */
  readonly selected: string
  readonly all: string
  readonly search: string
  readonly none: string
  readonly placeholder: string
  describe: (record: Record<string, unknown>) => Hit
}

const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null)

type Entity = 'product' | 'customer' | 'supplier' | 'cashier'

/** Read when shown, so they follow the language. */
const texts = (entity: Entity) => ({
  get selected() { return translate(`reports.entity.${entity}.selected`) },
  get all() { return translate(`reports.entity.${entity}.all`) },
  get search() { return translate(`reports.entity.${entity}.search`) },
  get none() { return translate(`reports.entity.${entity}.none`) },
  get placeholder() { return translate(`reports.entity.${entity}.placeholder`) },
})

export const ENTITY_SOURCES: Record<string, EntitySource> = {
  product: {
    permission: 'products.view',
    list: '/products',
    detail: (id) => `/products/${id}`,
    ...texts('product'),
    describe: (r) => ({ id: String(r.id), name: String(r.name ?? ''), hint: str((r.variants as { sku?: string }[] | undefined)?.[0]?.sku) }),
  },
  customer: {
    permission: 'customers.view',
    list: '/customers',
    detail: (id) => `/customers/${id}`,
    ...texts('customer'),
    describe: (r) => ({ id: String(r.id), name: String(r.name ?? ''), hint: [str(r.code), str(r.phone)].filter(Boolean).join(' · ') || null }),
  },
  supplier: {
    permission: 'suppliers.view',
    list: '/suppliers',
    detail: (id) => `/suppliers/${id}`,
    ...texts('supplier'),
    describe: (r) => ({ id: String(r.id), name: String(r.name ?? ''), hint: str(r.code) }),
  },
  cashier: {
    permission: 'users.view',
    list: '/users',
    detail: (id) => `/users/${id}`,
    ...texts('cashier'),
    describe: (r) => ({ id: String(r.id), name: String(r.name ?? ''), hint: str(r.email) }),
  },
}
