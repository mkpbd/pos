import type { FormValues } from '../builder/elements/form-values'
import type { CheckoutValues } from './schema'

/**
 * CX1: what the shopper typed in the checkout, kept for this tab (sessionStorage) so a reload, or
 * a trip back to the cart, does not make them type it again. Only their own details are kept —
 * contact, the new address, the pickup point, the note and the answers to the store's own fields
 * (CF1; CB3: and the design's own inputs); prices, delivery and payment are chosen afresh. It is per account ("guest" before signing in), never leaves the browser, ends
 * with the tab and is removed once the order is placed.
 */
const PREFIX = 'sf:checkout-draft:'

export const DRAFT_FIELDS = [
  'name',
  'email',
  'phone',
  'fulfilment',
  'pickup_point_id',
  'address_choice',
  'recipient_name',
  'address_phone',
  'division_id',
  'district_id',
  'area',
  'area_id',
  'address_line',
  'postcode',
  'notes',
] as const satisfies readonly (keyof CheckoutValues)[]

type DraftField = (typeof DRAFT_FIELDS)[number]
export type CheckoutDraft = Partial<Pick<CheckoutValues, DraftField>> & { other_recipient?: boolean; custom_fields?: Record<string, string>; design_fields?: FormValues }

/** CF1: the non-empty string answers of a stored or typed `custom_fields`. */
function answersOf(source: unknown): Record<string, string> | null {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null
  const answers: Record<string, string> = {}
  for (const [key, value] of Object.entries(source)) if (typeof value === 'string' && value !== '') answers[key] = value
  return Object.keys(answers).length > 0 ? answers : null
}

/** CB3: the given answers to a design's own inputs (text, a tick, chosen options). */
function designAnswersOf(source: unknown): FormValues | null {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null
  const answers: FormValues = {}
  for (const [key, value] of Object.entries(source)) {
    if ((typeof value === 'string' && value !== '') || value === true) answers[key] = value
    else if (Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'string')) answers[key] = value
  }
  return Object.keys(answers).length > 0 ? answers : null
}

const keyFor = (owner: string) => PREFIX + owner

export function readCheckoutDraft(owner: string): CheckoutDraft | null {
  try {
    const raw = sessionStorage.getItem(keyFor(owner))
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const source = parsed as Record<string, unknown>
    const draft: CheckoutDraft = {}
    for (const field of DRAFT_FIELDS) {
      const value = source[field]
      if (typeof value !== 'string') continue
      if (field === 'fulfilment' && value !== 'delivery' && value !== 'pickup') continue
      ;(draft as Record<string, string>)[field] = value
    }
    if (source.other_recipient === true) draft.other_recipient = true
    const answers = answersOf(source.custom_fields)
    if (answers) draft.custom_fields = answers
    const designAnswers = designAnswersOf(source.design_fields)
    if (designAnswers) draft.design_fields = designAnswers
    return draft
  } catch {
    return null
  }
}

export function saveCheckoutDraft(owner: string, values: Partial<CheckoutValues>, otherRecipient: boolean): void {
  const draft: Record<string, unknown> = {}
  for (const field of DRAFT_FIELDS) {
    const value = values[field]
    if (typeof value === 'string' && value !== '') draft[field] = value
  }
  const answers = answersOf(values.custom_fields)
  if (answers) draft.custom_fields = answers
  const designAnswers = designAnswersOf(values.design_fields)
  if (designAnswers) draft.design_fields = designAnswers
  // The recipient fields copy the contact person unless someone else receives the order.
  if (!otherRecipient) {
    delete draft.recipient_name
    delete draft.address_phone
  } else {
    draft.other_recipient = true
  }
  try {
    if (Object.keys(draft).length === 0) sessionStorage.removeItem(keyFor(owner))
    else sessionStorage.setItem(keyFor(owner), JSON.stringify(draft))
  } catch {
    // Storage blocked or full: the checkout works, it just forgets on reload.
  }
}

export function clearCheckoutDraft(owner: string): void {
  try {
    sessionStorage.removeItem(keyFor(owner))
  } catch {
    // Nothing kept.
  }
}

/** Every draft of this tab (tests start fresh). */
export function forgetCheckoutDrafts(): void {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i)
      if (key?.startsWith(PREFIX)) sessionStorage.removeItem(key)
    }
  } catch {
    // Nothing kept.
  }
}

/**
 * The form's starting values with the draft laid over them. A saved address chosen before stays
 * chosen only while it is still in the book; a draft of an address book choice that is gone falls
 * back to the default one.
 */
export function withDraft(values: CheckoutValues, draft: CheckoutDraft | null, savedAddressIds: readonly string[], newAddress: string): CheckoutValues {
  if (!draft) return values
  const next: CheckoutValues = { ...values }
  for (const field of DRAFT_FIELDS) {
    const value = draft[field]
    if (value === undefined) continue
    if (field === 'address_choice' && value !== newAddress && !savedAddressIds.includes(value)) continue
    ;(next as Record<string, unknown>)[field] = value
  }
  if (draft.custom_fields) next.custom_fields = { ...values.custom_fields, ...draft.custom_fields }
  return next
}
