/**
 * BN4: the words printed on a sale receipt (HTML and the till's ESC/POS print), in the store's
 * receipt language (`sale.receipt.language`, organization setting; English by default) — not the
 * cashier's screen language. Both dictionaries ship with the app (no lazy load at print time).
 * English is exactly what the receipts printed before; Bangla keeps Latin digits and the shared
 * money formatter. Product, customer, offer and shop names print as entered.
 */
import type { ReceiptLoyalty } from '@/features/sales/api'
import { paymentRowLabel } from '@/features/sales/payment-label'
import { addDecimal, compareDecimal } from '@/lib/money'

export type ReceiptLanguage = 'en' | 'bn'

const EN = {
  bin: 'BIN: {bin}',
  tel: 'Tel: {phone}',
  mushak: 'Mushak-6.3',
  taxInvoice: 'Tax invoice',
  receipt: 'Receipt',
  cashier: 'Cashier: {name}',
  customer: 'Customer: {name}',
  walkIn: 'Walk-in',
  buyerBin: 'Buyer BIN: {bin}',
  cancelled: 'CANCELLED',
  cancelledBanner: '*** CANCELLED ***',
  copy: 'COPY',
  copyBanner: '*** COPY ***',
  newItems: 'New items',
  priceApprovedLine: 'price approved by {name}',
  priceApproved: 'Price approved by {name}',
  was: 'was {price}',
  lineDiscount: 'discount',
  inclVat: 'incl. VAT',
  vat: 'VAT',
  serials: 'S/N',
  batch: 'Batch {number}',
  exp: 'exp {date}',
  offer: 'Offer: {name}',
  item: 'Item',
  qty: 'Qty',
  price: 'Price',
  discount: 'Discount',
  tax: 'Tax',
  amount: 'Amount',
  subtotal: 'Subtotal',
  inclPromotion: 'incl. {name}',
  coupon: 'Coupon',
  taxIncluded: 'Tax (included)',
  total: 'TOTAL',
  rounding: 'Rounding',
  payable: 'To pay',
  change: 'Change',
  balanceDue: 'Balance due',
  payBy: 'Pay by',
  previousDue: 'Previous due',
  totalDue: 'Total due',
  youSaved: 'You saved',
  storeCreditLeft: 'Store credit left',
  pointsEarned: 'Points earned',
  pointsBalance: 'Points balance',
  pointsExpiring: 'Points expiring by {date}',
  thanks: 'Thank you for shopping with us!',
  online: 'Your receipt online:',
  moneyReceipt: 'Money receipt',
  customerLabel: 'Customer',
  amountPaid: 'Paid',
  paidBy: 'Paid by',
  dueNow: 'Due now',
  paymentThanks: 'Thank you for your payment!',
  exchangeFor: 'Exchange for {sale} ({return})',
  againstOwed: 'Against amount owed',
  returnedValue: 'Returned value',
  refunded: 'Refunded to customer',
  mushakCancelled: 'Cancelled',
  mushakTitle: 'Mushak-6.3 — Tax invoice',
  seller: 'Seller',
  buyer: 'Buyer',
  invoiceNo: 'Invoice no.:',
  issuedAt: 'Date & time of issue: {at}',
  description: 'Description',
  unit: 'Unit',
  unitPrice: 'Unit price',
  value: 'Value',
  sd: 'SD',
  vatRate: 'VAT rate',
  mushakTotal: 'Total',
  valueExclVat: 'Value (excl. VAT)',
  supplementaryDuty: 'Supplementary duty',
  vatIncluded: 'VAT (included in prices)',
  signature: 'Authorised signature',
}

export type ReceiptTextKey = keyof typeof EN

const BN: Record<ReceiptTextKey, string> = {
  bin: 'বিআইএন: {bin}',
  tel: 'ফোন: {phone}',
  mushak: 'মূসক-6.3',
  taxInvoice: 'কর চালানপত্র',
  receipt: 'রসিদ',
  cashier: 'ক্যাশিয়ার: {name}',
  customer: 'কাস্টমার: {name}',
  walkIn: 'সাধারণ কাস্টমার',
  buyerBin: 'ক্রেতার বিআইএন: {bin}',
  cancelled: 'বাতিল',
  cancelledBanner: '*** বাতিল ***',
  copy: 'কপি',
  copyBanner: '*** কপি ***',
  newItems: 'নতুন পণ্য',
  priceApprovedLine: 'দাম অনুমোদন: {name}',
  priceApproved: 'দাম অনুমোদন: {name}',
  was: 'আগে {price}',
  lineDiscount: 'ছাড়',
  inclVat: 'ভ্যাটসহ',
  vat: 'ভ্যাট',
  serials: 'সিরিয়াল',
  batch: 'ব্যাচ {number}',
  exp: 'মেয়াদ {date}',
  offer: 'অফার: {name}',
  item: 'পণ্য',
  qty: 'পরিমাণ',
  price: 'দাম',
  discount: 'ছাড়',
  tax: 'ভ্যাট',
  amount: 'টাকা',
  subtotal: 'সাবটোটাল',
  inclPromotion: 'এর মধ্যে {name}',
  coupon: 'কুপন',
  taxIncluded: 'ভ্যাট (দামের মধ্যে)',
  total: 'মোট',
  rounding: 'রাউন্ডিং',
  payable: 'দিতে হবে',
  change: 'ফেরত',
  balanceDue: 'বাকি',
  payBy: 'পরিশোধের শেষ তারিখ',
  previousDue: 'আগের বাকি',
  totalDue: 'মোট বাকি',
  youSaved: 'আপনার সাশ্রয়',
  storeCreditLeft: 'অবশিষ্ট স্টোর ক্রেডিট',
  pointsEarned: 'অর্জিত পয়েন্ট',
  pointsBalance: 'পয়েন্ট ব্যালান্স',
  pointsExpiring: '{date}-এর মধ্যে মেয়াদ শেষ',
  thanks: 'কেনাকাটার জন্য ধন্যবাদ!',
  online: 'অনলাইনে আপনার রসিদ:',
  moneyReceipt: 'টাকা জমার রসিদ',
  customerLabel: 'কাস্টমার',
  amountPaid: 'জমা',
  paidBy: 'পদ্ধতি',
  dueNow: 'এখন বাকি',
  paymentThanks: 'টাকা জমা দেওয়ার জন্য ধন্যবাদ!',
  exchangeFor: '{sale} ({return})-এর এক্সচেঞ্জ',
  againstOwed: 'বাকির সাথে সমন্বয়',
  returnedValue: 'ফেরত পণ্যের মূল্য',
  refunded: 'কাস্টমারকে ফেরত',
  mushakCancelled: 'বাতিল',
  mushakTitle: 'মূসক-6.3 — কর চালানপত্র',
  seller: 'বিক্রেতা',
  buyer: 'ক্রেতা',
  invoiceNo: 'চালানপত্র নং:',
  issuedAt: 'ইস্যুর তারিখ ও সময়: {at}',
  description: 'পণ্যের বিবরণ',
  unit: 'একক',
  unitPrice: 'একক দাম',
  value: 'মূল্য',
  sd: 'সম্পূরক শুল্ক',
  vatRate: 'ভ্যাটের হার',
  mushakTotal: 'মোট',
  valueExclVat: 'মূল্য (ভ্যাট ছাড়া)',
  supplementaryDuty: 'সম্পূরক শুল্ক',
  vatIncluded: 'ভ্যাট (দামের মধ্যে)',
  signature: 'অনুমোদিত স্বাক্ষর',
}

/** Payment methods on a Bangla receipt (the server's `method_label` is English). */
const BN_METHODS: Record<string, string> = {
  cash: 'ক্যাশ',
  card: 'কার্ড',
  mobile_banking: 'মোবাইল ব্যাংকিং',
  bank_transfer: 'ব্যাংক ট্রান্সফার',
  cheque: 'চেক',
  loyalty_points: 'লয়্যালটি পয়েন্ট',
  store_credit: 'স্টোর ক্রেডিট',
  gift_card: 'গিফট কার্ড',
  exchange: 'এক্সচেঞ্জ',
}

/** WAL1: the wallets on a Bangla receipt. */
const BN_WALLETS: Record<string, string> = { bkash: 'বিকাশ', nagad: 'নগদ', rocket: 'রকেট', upay: 'উপায়' }

export type ReceiptText = {
  language: ReceiptLanguage
  t: (key: ReceiptTextKey, vars?: Record<string, string | number>) => string
  /** The sale time: English as before (the browser's own format); Bangla months with Latin digits. */
  date: (iso: string, timeZone: string | null | undefined) => string
  paymentRow: (p: { method: string; method_label: string | null; reference: string | null; wallet?: string | null; wallet_label?: string | null }) => { label: string; reference: string | null }
}

/** The receipt language of a sale (anything but `bn` is English). */
export function receiptLanguage(receipt: { language?: string | null } | null | undefined): ReceiptLanguage {
  return receipt?.language === 'bn' ? 'bn' : 'en'
}

export function receiptText(language: ReceiptLanguage): ReceiptText {
  const dictionary = language === 'bn' ? BN : EN
  return {
    language,
    t: (key, vars) => dictionary[key].replace(/\{(\w+)\}/g, (match, name: string) => (vars && name in vars ? String(vars[name]) : match)),
    date: (iso, timeZone) =>
      new Date(iso).toLocaleString(language === 'bn' ? 'bn-BD' : undefined, {
        timeZone: timeZone ?? undefined,
        dateStyle: 'medium',
        timeStyle: 'short',
        ...(language === 'bn' ? { numberingSystem: 'latn' } : {}),
      }),
    paymentRow: (p) => paymentRowLabel(language === 'bn' && BN_METHODS[p.method]
      ? { ...p, method_label: BN_METHODS[p.method] ?? null, wallet_label: p.wallet ? BN_WALLETS[p.wallet] ?? p.wallet_label : null }
      : p),
  }
}

/**
 * CT2: what the customer owed before this sale and owes with it, as it was then (null: nothing owed
 * before, a walk-in or cancelled sale, or a sale from before CT2). Never on the public receipt page.
 * An exchange gives the total only: its return has already lowered what was owed before the sale.
 */
export function previousDue(sale: { status: string; due_total: string; balance_before?: string | null; exchange?: unknown }): { before: string | null; total: string } | null {
  if (!sale.balance_before || sale.status === 'cancelled' || compareDecimal(sale.balance_before, '0') <= 0) return null
  return { before: sale.exchange ? null : sale.balance_before, total: addDecimal(sale.balance_before, sale.due_total, 2) }
}

/** LOY2: the points rows print when the sale earned or spent points or the customer has some. */
export function showPoints(loyalty: ReceiptLoyalty | null | undefined, payments: { method: string }[]): loyalty is ReceiptLoyalty {
  return !!loyalty && (loyalty.earned !== 0 || loyalty.balance > 0 || payments.some((p) => p.method === 'loyalty_points'))
}

/** "42 (Gold)" — the balance with the tier when the customer has one. */
export function pointsBalanceText(loyalty: ReceiptLoyalty): string {
  return loyalty.tier ? `${loyalty.balance} (${loyalty.tier})` : String(loyalty.balance)
}
