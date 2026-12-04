/**
 * BN2: common English UI words that must not be left on a screen rendered in Bangla. No
 * allowlist: tests keep their fixture data (names, numbers) free of these words, so any hit is
 * an untranslated label, button, header, state or toast. (BN3a: "Close" is checked too — the shared
 * dialog / sheet X button reads the admin's language through CloseLabelContext.)
 */
export const ENGLISH_UI_WORDS = [
  'Add', 'Active', 'Actions', 'All', 'Amount', 'Approve', 'Approved', 'Archive', 'Archived', 'Back', 'Balance', 'Cancel',
  'Cancelled', 'Cash', 'Category', 'Change', 'Close', 'Completed', 'Customer', 'Customers', 'Date', 'Delete', 'Discount',
  'Due', 'Edit', 'Entry', 'Export', 'Filter', 'From', 'Group', 'Inactive', 'Invoice', 'Issue', 'Issued', 'Loading', 'Method',
  'Name', 'New', 'No', 'None', 'Notes', 'Paid', 'Payment', 'Payments', 'Pending', 'Phone', 'Points', 'Price', 'Print',
  'Reason', 'Receipt', 'Reference', 'Refund', 'Refunds', 'Reject', 'Rejected', 'Remove', 'Return', 'Returns', 'Sale',
  'Sales', 'Save', 'Search', 'Send', 'Status', 'Stock', 'Store', 'Subtotal', 'Tax', 'Time', 'Total', 'Totals', 'Type',
  'View', 'Void', 'Voided', 'Walk-in', 'Yes',
] as const

const PATTERN = new RegExp(`(?<![\\p{L}\\p{N}-])(${ENGLISH_UI_WORDS.join('|')})(?![\\p{L}\\p{N}-])`, 'giu')

/** The English UI words found in `text` (case-insensitive, whole words), each once, in order of appearance. */
export function englishLeftovers(text: string): string[] {
  return [...new Set([...text.matchAll(PATTERN)].map((m) => m[1] as string))]
}

/** All text of an element, including aria-labels, titles and placeholders (what a screen reader or a hover shows). */
export function screenText(root: HTMLElement): string {
  const attributes = [...root.querySelectorAll('[aria-label], [title], [placeholder]')].flatMap((el) =>
    ['aria-label', 'title', 'placeholder'].map((name) => el.getAttribute(name) ?? ''),
  )
  return [root.textContent ?? '', ...attributes].join('\n')
}
