import { accountWindowParts, reverseJournalWindowParts, transferWindowParts } from '@/features/accounting/pages/accounting-windows.design'
import { attributeWindowParts, brandWindowParts, categoryWindowParts, taxWindowParts, unitWindowParts } from '@/features/catalog/components/catalog-windows.design'
import { customerGroupWindowParts, customerWindowParts } from '@/features/customers/components/customer-windows.design'
import {
  employeeWindowParts,
  holidayWindowParts,
  holidaysBulkWindowParts,
  leaveCompanyWindowParts,
  leaveForStaffWindowParts,
  leaveRequestWindowParts,
  leaveTypeWindowParts,
  payrollRunWindowParts,
  salaryWindowParts,
  shiftWindowParts,
} from '@/features/hr/components/hr-windows.design'
import { webBrandWindowParts, webCategoryWindowParts } from '@/features/online-catalog/pages/web-taxonomy-pages.design'
import { couponLimitWindowParts } from '@/features/promotions/components/coupon-windows.design'
import { rejectReviewWindowParts } from '@/features/reviews/components/review-windows.design'
import { supplierWindowParts } from '@/features/suppliers/components/supplier-window.design'
import type { AppPageDefinition, AppPartDefinition, PageName } from './define-page'
import type { Frame } from './frames'

/*
 * U5b: the windows (dialogs, sheets) that can be designed. A window is a small page of its own: it
 * has a definition file beside it (`<window>.design.ts`), its `Dialog` carries its id
 * (components/common/page-window.tsx), and its design is a document of its own (`app:<id>`). It is
 * listed with the page it is opened from, whose address and permissions are also its own.
 *
 * Not here: windows that only ask "are you sure?" (`ConfirmDialog`), which say what they are about
 * in words of the moment, and windows of protected functions (payments, stock, access), which come
 * with their pages (U8, accounting first).
 */

const named = (en: string, bn: string): PageName => ({ en, bn })

type Window = readonly [id: string, page: string, title: PageName, parts: AppPageDefinition['parts']]

const WINDOWS: readonly Window[] = [
  ['window.customers.customer', 'customers.list', named('Customer: new and edit', 'কাস্টমার: নতুন ও এডিট'), customerWindowParts],
  ['window.customers.group', 'customers.list', named('Customer group: new and edit', 'কাস্টমার গ্রুপ: নতুন ও এডিট'), customerGroupWindowParts],
  ['window.suppliers.supplier', 'suppliers', named('Supplier: new and edit', 'সাপ্লায়ার: নতুন ও এডিট'), supplierWindowParts],
  ['window.catalog.category', 'catalog', named('Category: new and edit', 'ক্যাটাগরি: নতুন ও এডিট'), categoryWindowParts],
  ['window.catalog.brand', 'catalog', named('Brand: new and edit', 'ব্র্যান্ড: নতুন ও এডিট'), brandWindowParts],
  ['window.catalog.unit', 'catalog', named('Unit: new and edit', 'ইউনিট: নতুন ও এডিট'), unitWindowParts],
  ['window.catalog.tax', 'catalog', named('Tax rate: new and edit', 'ট্যাক্স রেট: নতুন ও এডিট'), taxWindowParts],
  ['window.catalog.attribute', 'catalog', named('Attribute: new and edit', 'অ্যাট্রিবিউট: নতুন ও এডিট'), attributeWindowParts],
  ['window.reviews.reject', 'reviews', named('Reject a review', 'রিভিউ বাতিল'), rejectReviewWindowParts],
  ['window.storefront.category', 'storefront.categories', named('Category on the store', 'স্টোরে ক্যাটাগরি'), webCategoryWindowParts],
  ['window.storefront.brand', 'storefront.brands', named('Brand on the store', 'স্টোরে ব্র্যান্ড'), webBrandWindowParts],
  ['window.promotions.coupon-limit', 'promotions.promotion', named('Usage limit of a coupon code', 'কুপন কোডের ব্যবহার সীমা'), couponLimitWindowParts],
  ['window.hr.employee', 'hr.employees', named('Employee: new and edit', 'কর্মী: নতুন ও এডিট'), employeeWindowParts],
  ['window.hr.leave-company', 'hr.employees.employee', named('Employee leaves the company', 'কর্মীর চাকরি ছাড়া'), leaveCompanyWindowParts],
  ['window.hr.salary', 'hr.employees.employee', named('New salary', 'নতুন বেতন'), salaryWindowParts],
  ['window.hr.shift', 'hr.shifts', named('Shift: new and edit', 'শিফট: নতুন ও এডিট'), shiftWindowParts],
  ['window.hr.leave-request', 'hr.leave', named('Leave request', 'ছুটির আবেদন'), leaveRequestWindowParts],
  ['window.hr.leave-for-staff', 'hr.leave.requests', named('Leave request for an employee', 'কর্মীর হয়ে ছুটির আবেদন'), leaveForStaffWindowParts],
  ['window.hr.holiday', 'hr.holidays', named('Holiday: new and edit', 'ছুটির দিন: নতুন ও এডিট'), holidayWindowParts],
  ['window.hr.holidays-bulk', 'hr.holidays', named('Many holidays at once', 'একসাথে অনেক ছুটির দিন'), holidaysBulkWindowParts],
  ['window.hr.payroll-run', 'hr.payroll', named('New payroll run', 'নতুন বেতন রান'), payrollRunWindowParts],
  ['window.hr.leave-type', 'hr.settings', named('Leave type: new and edit', 'ছুটির ধরন: নতুন ও এডিট'), leaveTypeWindowParts],
  ['window.accounting.account', 'accounting', named('Account: new and edit', 'হিসাব: নতুন ও এডিট'), accountWindowParts],
  ['window.accounting.transfer', 'accounting', named('Transfer money', 'টাকা ট্রান্সফার'), transferWindowParts],
  ['window.accounting.reverse-journal', 'accounting.journals.journal', named('Reverse a journal', 'জার্নাল উল্টে দেওয়া'), reverseJournalWindowParts],
]

/** The window as one part, as every page has it (U2): it stays as it is, with content around it. */
const WHOLE: AppPartDefinition = { label: 'appDesigns.part.window', class: 'functional', whole: true }

/** The parts each window marks, by its id. */
export const WINDOW_PARTS: Readonly<Record<string, AppPageDefinition['parts']>> = Object.fromEntries(WINDOWS.map(([id, , , parts]) => [id, parts]))

/** The windows as pages: each with the address and the group of the page it is opened from. */
export function windowsOf(frames: readonly Frame[]): AppPageDefinition[] {
  return WINDOWS.flatMap(([id, page, title, parts]) => {
    const host = frames.find((frame) => frame.id === page)
    return host ? [{ id, title, group: host.group, route: host.route, window: { page }, parts: { ...parts, page: WHOLE } }] : []
  })
}
