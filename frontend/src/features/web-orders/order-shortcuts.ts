import { useEffect, useEffectEvent } from 'react'
import type { WebOrder, WebOrderAction, WebOrderAddress } from '@/features/web-orders/api'
import type { AdminTranslate } from '@/i18n/types'
import { trimDecimal } from '@/lib/money'

/**
 * WO3: single-key shortcuts on the web order pages. A key counts only on the bare page: not
 * with Ctrl / Alt / Cmd, not while typing in a box, and never behind an open dialog or menu.
 */
export function isPageShortcut(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return false
  const target = e.target instanceof HTMLElement ? e.target : null
  if (target && (target.isContentEditable || target.closest('input, textarea, select, [contenteditable="true"]'))) return false
  return !document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')
}

/** Calls `onKey` with the lower-case key of each page shortcut. */
export function usePageShortcuts(onKey: (key: string, e: KeyboardEvent) => void) {
  const handle = useEffectEvent((e: KeyboardEvent) => {
    if (isPageShortcut(e)) onKey(e.key.length === 1 ? e.key.toLowerCase() : e.key, e)
  })
  useEffect(() => {
    const listener = (e: KeyboardEvent) => handle(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])
}

/** The key that opens each main step on the order page (cancel and going back have none). */
export const STEP_KEYS: Partial<Record<WebOrderAction, string>> = {
  confirm: 'c',
  confirm_payment: 'c',
  process: 'p',
  ship: 's',
  ready: 'r',
  deliver: 'd',
}

/** The step a key opens among the ones the order allows, or null. */
export function stepForKey(key: string, actions: readonly WebOrderAction[]): WebOrderAction | null {
  return actions.find((a) => STEP_KEYS[a] === key) ?? null
}

// ── Contact ──────────────────────────────────────────────────────────────────

/** A WhatsApp number (country code, digits only) for a phone; Bangladeshi 01… numbers get 880. Null when it cannot be one. */
export function whatsappNumber(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '')
  if (/^01\d{9}$/.test(digits)) return `88${digits}`
  if (/^1\d{9}$/.test(digits)) return `880${digits}`
  if (/^00\d{8,}$/.test(digits)) return digits.slice(2)
  return digits.length >= 8 ? digits : null
}

/** The address as one block of text, ready to paste into a courier's booking page. */
export function addressText(a: WebOrderAddress): string {
  const place = [a.district, a.division].filter(Boolean).join(', ')
  return [a.recipient_name, a.phone, [a.address_line, a.area].filter(Boolean).join(', '), [place, a.postcode].filter(Boolean).join(' ')].filter(Boolean).join('\n')
}

/**
 * The order in a few lines, to paste into a chat with the customer or a colleague: number and
 * status, who and where, the items, delivery and the total with how it is paid.
 */
export function orderSummaryText(order: WebOrder, t: AdminTranslate, money: (amount: string, currency?: string) => string, labels: { status: string; payment: string; paymentStatus: string }): string {
  const who = [order.contact.name, order.contact.phone].filter(Boolean).join(' · ')
  const where = order.fulfilment === 'pickup'
    ? t('webOrders.summary.pickup', { name: order.pickup_point?.name ?? order.shipping_method_name ?? '' })
    : order.shipping_address ? addressText({ ...order.shipping_address, recipient_name: '', phone: null }).trim() : ''
  const items = order.lines.map((l) => `${trimDecimal(l.quantity)} × ${l.variant_name ? `${l.product_name} — ${l.variant_name}` : l.product_name} · ${money(l.line_total)}`)
  return [
    `${t('webOrders.summary.order', { number: order.number })} · ${labels.status}`,
    who,
    where,
    '',
    ...items,
    t('webOrders.summary.delivery', { amount: money(order.shipping_total) }),
    t('webOrders.summary.total', { amount: money(order.total, order.currency), payment: labels.payment, status: labels.paymentStatus }),
  ].filter((line, i, all) => line !== '' || (i > 0 && all[i - 1] !== '')).join('\n').trim()
}
