import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bn } from '@/i18n/bn'
import { en } from '@/i18n/en'
import { marksOf, pagesByRoute, textsOf, type Mark } from '@/test/page-marks'
import type { AppPartDefinition } from './define-page'
import { appPage, LAYOUTS, PARTS as PAGE_PARTS } from './registry'
import { WINDOW_PARTS } from './windows'

/*
 * U4, U5: a page's definition (`<page>.design.ts`) and its marks (`PagePart`, `PageItem`, `column`,
 * a `FormField`'s `name`) name the same things. An id only the definition has would be a setting
 * that does nothing; one only the page has could never be changed. Read from the source, part by
 * part and through the components the page draws (test/page-marks.ts).
 */

/** U5b: a component that draws each window (its `Dialog` there, or handed its id from there). */
const WINDOW_SOURCES: Readonly<Record<string, readonly [file: string, component: string]>> = {
  'window.customers.customer': ['features/customers/components/customer-dialog', 'CustomerDialog'],
  'window.customers.group': ['features/customers/pages/customers-page', 'CustomersPage'],
  'window.suppliers.supplier': ['features/suppliers/components/supplier-dialog', 'SupplierDialog'],
  'window.catalog.category': ['features/catalog/pages/catalog-page', 'CatalogPage'],
  'window.catalog.brand': ['features/catalog/pages/catalog-page', 'CatalogPage'],
  'window.catalog.unit': ['features/catalog/pages/catalog-page', 'CatalogPage'],
  'window.catalog.tax': ['features/catalog/pages/catalog-page', 'CatalogPage'],
  'window.catalog.attribute': ['features/catalog/components/attributes-section', 'AttributesSection'],
  'window.reviews.reject': ['features/reviews/components/reject-review-dialog', 'RejectReviewDialog'],
  'window.storefront.category': ['features/online-catalog/pages/web-taxonomy-pages', 'WebCategoriesPage'],
  'window.storefront.brand': ['features/online-catalog/pages/web-taxonomy-pages', 'WebBrandsPage'],
  'window.promotions.coupon-limit': ['features/promotions/components/coupons-panel', 'CouponsPanel'],
  'window.hr.employee': ['features/hr/components/employee-form', 'EmployeeFormDialog'],
  'window.hr.leave-company': ['features/hr/pages/employee-page', 'EmployeePage'],
  'window.hr.salary': ['features/hr/components/salary-tab', 'SalaryTab'],
  'window.hr.shift': ['features/hr/pages/shifts-page', 'ShiftsPage'],
  'window.hr.leave-request': ['features/hr/pages/leave-pages', 'MyLeavePage'],
  'window.hr.leave-for-staff': ['features/hr/pages/leave-pages', 'LeaveRequestsPage'],
  'window.hr.holiday': ['features/hr/pages/holidays-page', 'HolidaysPage'],
  'window.hr.holidays-bulk': ['features/hr/pages/holidays-page', 'HolidaysPage'],
  'window.hr.payroll-run': ['features/hr/pages/payroll-runs-page', 'PayrollRunsPage'],
  'window.hr.leave-type': ['features/hr/pages/hr-settings-page', 'HrSettingsPage'],
  'window.accounting.account': ['features/accounting/pages/accounts-page', 'ChartOfAccountsPage'],
  'window.accounting.transfer': ['features/accounting/pages/transfer-dialog', 'TransferDialog'],
  'window.accounting.reverse-journal': ['features/accounting/pages/journal-pages', 'JournalPage'],
}

const pages = pagesByRoute()
const PARTS: Readonly<Record<string, (typeof PAGE_PARTS)[string]>> = { ...PAGE_PARTS, ...WINDOW_PARTS }
const ids = Object.keys(PARTS)
const known = new Map<string, ReturnType<typeof marksOf>>()

function sourceOf(id: string): { file: string; component: string } {
  const window = WINDOW_SOURCES[id]
  return window ? { file: resolve(process.cwd(), `src/${window[0]}.tsx`), component: window[1] } : pages.get(appPage(id)!.route)!
}

function marksFor(id: string) {
  const found = known.get(id) ?? marksOf(sourceOf(id).file, sourceOf(id).component, appPage(id)!.window ? id : null)
  known.set(id, found)
  return found
}

/** The marks of a part by the ids the definition has; `also`: ids a list of the page may hold (`id={card.id}`). */
function inPart(id: string, part: string, fields: NonNullable<AppPartDefinition['fields']>) {
  const marks = marksFor(id).get(part) ?? []
  const lists = marks.filter((mark) => mark.id === null).map((mark) => mark.file)
  const also = new Set(lists.length > 0 ? [sourceOf(id).file, ...lists].flatMap(textsOf) : [])
  return { also, marks: marks.filter((mark): mark is Mark & { id: string } => mark.id !== null && Object.hasOwn(fields, mark.id)) }
}

/** The ids of each row, in the page's order. */
function rowsOf(marks: readonly (Mark & { id: string })[]): string[][] {
  const rows = new Map<number, Set<string>>()
  for (const { id, row } of marks) if (row !== null) rows.set(row, (rows.get(row) ?? new Set()).add(id))
  return [...rows.values()].map((row) => [...row])
}

function problemsOf(id: string): string[] {
  return Object.entries(PARTS[id]!).flatMap(([part, { fields = {} }]) => {
    if (!marksFor(id).has(part)) return [`${part}: the page does not mark it`]
    const { marks, also } = inPart(id, part, fields)
    const found = new Set(marks.map((mark) => mark.id))
    const missing = Object.keys(fields).filter((field) => !found.has(field) && !also.has(field)).map((field) => `${part}.${field}: not marked in this part`)
    const order = rowsOf(marks).flatMap((row) => {
      const wanted = Object.keys(fields).filter((field) => row.includes(field))
      return wanted.join() === row.join() ? [] : [`${part}: the page has ${row.join(', ')} – the definition ${wanted.join(', ')}`]
    })
    const wrong = marks.flatMap((mark) => {
      const field = fields[mark.id]!
      const name = `${part}.${mark.id}`
      return [
        mark.kind === 'item' && mark.words && field.words === false && `${name}: takes the design's words, the definition says it has none`,
        mark.kind === 'item' && !mark.words && field.words !== false && `${name}: draws its own words, whatever the design has`,
        mark.row === null && !field.fixed && Object.keys(fields).length > 1 && `${name}: stands in no row, so it is \`inPlace\``,
        field.span && !mark.sized && `${name}: stands in no \`PageFields\`, so it has no width to choose`,
        field.help && mark.help !== true && `${name}: ${mark.help === 'live' ? 'its help text is live' : 'it draws no help text of the design'}`,
        mark.required && !field.required && `${name}: the page asks for it, so it is \`needed\``,
      ].filter((problem) => problem !== false && problem !== undefined)
    })
    // One that can be moved is moved among the others: in one row, or in one table.
    const apart = [['item', 'input'], ['heading']].flatMap((kinds) => {
      const free = marks.filter((mark) => kinds.includes(mark.kind) && mark.row !== null && !fields[mark.id]!.fixed)
      const rows = rowsOf(free)
      return rows.length < 2 || rows.some((row) => row.length === new Set(free.map((mark) => mark.id)).size) ? [] : [`${part}: cannot be moved from one row to another: ${rows.map((row) => row.join(', ')).join(' | ')}`]
    })
    return [...missing, ...order, ...new Set(wrong), ...apart]
  })
}

describe('what a page marks and what its definition names (U4, U5)', () => {
  it('U5b: every window is read from a component that draws it', () => {
    expect(Object.keys(WINDOW_SOURCES).sort()).toEqual(Object.keys(WINDOW_PARTS).sort())
    for (const id of Object.keys(WINDOW_PARTS)) expect([...marksFor(id).keys()], id).toEqual(expect.arrayContaining(['header', 'footer']))
  })

  it.each(ids)('%s has each part, and in it each column, input, value and button, as its definition says', (id) => {
    expect(problemsOf(id)).toEqual([])
  })

  it('nothing is marked that no definition names', () => {
    // A component can belong to several pages (a new record and an existing one): one of them names it.
    const named = new Set(ids.flatMap((id) => Object.entries(PARTS[id]!).flatMap(([part, { fields = {} }]) => [part, ...Object.keys(fields).map((field) => `${part}.${field}`)])))
    const strangers = ids.flatMap((id) =>
      [...marksFor(id)].flatMap(([part, marks]) => {
        if (part === null) return marks.filter((mark) => mark.kind === 'item' || mark.kind === 'input').map((mark) => `${id}: ${mark.id} stands in no part`)
        const own = PARTS[id]![part]
        return [
          ...(own || named.has(part) ? [] : [`${id}: ${part}`]),
          ...marks.flatMap((mark) => (mark.id === null || Object.hasOwn(own?.fields ?? {}, mark.id) || named.has(`${part}.${mark.id}`) ? [] : [`${id}: ${part}.${mark.id}`])),
        ]
      }),
    )
    expect([...new Set(strangers)]).toEqual([])
  })

  it('a column is marked on its heading and on its cells', () => {
    const uneven = ids.flatMap((id) =>
      [...marksFor(id)].flatMap(([part, marks]) => {
        const of = (kind: Mark['kind']) => new Set(marks.filter((mark) => mark.kind === kind).map((mark) => mark.id))
        const [heads, cells] = [of('heading'), of('cell')]
        return [...heads, ...cells].filter((column) => !heads.has(column) || !cells.has(column)).map((column) => `${id}: ${part}.${column}`)
      }),
    )
    expect(uneven).toEqual([])
  })

  it('what stands side by side is named once, takes the whole row, and is on the page', () => {
    for (const [id, { width, rows = [] }] of Object.entries(LAYOUTS)) {
      const parts = Object.keys(PARTS[id]!)
      const placed = rows.flatMap((row) => row.columns.flatMap((column) => column.parts))
      expect(placed.filter((part, i) => !parts.includes(part) || placed.indexOf(part) !== i), id).toEqual([])
      if (width !== undefined) expect(width, id).toMatch(/^\d+rem$/)
      for (const { columns } of rows) {
        expect(columns.length, id).toBeGreaterThan(1)
        expect(columns.reduce((sum, column) => sum + column.width.base, 0), id).toBeCloseTo(100, 0)
      }
    }
  })

  it('the editor has a name for each, its own within the part, in both languages', () => {
    for (const texts of [en, bn] as Record<string, unknown>[]) {
      for (const id of ids) {
        for (const [part, { label, fields = {} }] of Object.entries(appPage(id)!.parts)) {
          const names = Object.values(fields).map((field) => texts[field.label])
          for (const name of [texts[label], ...names]) {
            expect(name, `${id}:${part}`).toEqual(expect.any(String))
            expect(name, `${id}:${part}`).not.toMatch(/[{}]/)
          }
          expect(names.filter((name, i) => names.indexOf(name) !== i), `${id}:${part}`).toEqual([])
        }
      }
    }
  })
})
