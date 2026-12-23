import type { BuilderNode, Element } from '@/storefront/builder/types'
import { writeBase } from '../inline-edit'
import { elementTextEntries } from './ai-writer-model'

/*
 * PB2 (B24e): Bangla first. While the editor edits Bangla ("Edit in: বাংলা"), the inspector's
 * main text fields edit the Bangla texts and the "English" box under them edits the base (English)
 * texts. The forms are not changed: the inspector hands them a *swapped* node — each translatable
 * text's base value and its `translations.bn` value trade places — and swaps every change back.
 *
 * Rules, per text (registry pattern expanded, list items included):
 * - swapped view: main = Bangla (or '' when there is none; null stays null = "use the default"),
 *   box = English (left out when blank);
 * - back: a text whose two values did not change keeps exactly what it had; otherwise Bangla = the
 *   main value (blank = none) and English = the box value (blank stays blank, so a required one
 *   shows its problem on the box); a text that did not exist before (a new list item) gets its
 *   Bangla text as English too, since the server needs a base text and a Bangla shop's English
 *   readers are better served by it than by a placeholder;
 * - Bangla keys of texts that are gone (a removed list item) are dropped.
 * The store keeps the real node; only the inspector sees the swapped one.
 */

type Translations = Record<string, Record<string, string>>

const translationsOf = (node: BuilderNode): Translations => ((node as { translations?: Translations }).translations ?? {}) as Translations

function withBn(node: Element, bn: Record<string, string>): Element {
  const translations: Translations = { ...translationsOf(node) }
  if (Object.keys(bn).length > 0) translations.bn = bn
  else delete translations.bn
  return { ...node, translations } as Element
}

/** Reads one stored text (null = "use the default"; anything else not a string = '') by its entry key. */
function baseValues(node: BuilderNode): Map<string, string | null> {
  const out = new Map<string, string | null>()
  for (const entry of elementTextEntries(node, { all: true })) out.set(entry.key, entry.value === '' && isNullAt(node, entry.key) ? null : entry.value)
  return out
}

/** Whether the stored value at an entry key is null (entries report null as ''). */
function isNullAt(node: BuilderNode, key: string): boolean {
  const props = (node as { props?: unknown }).props
  const roots = [props, typeof props === 'object' && props !== null ? (props as { config?: unknown }).config : undefined]
  return roots.some((root) => lookup(root, key.split('.')) === null)
}

function lookup(root: unknown, parts: readonly string[]): unknown {
  if (parts.length === 0) return root
  const [part, ...rest] = parts as [string, ...string[]]
  if (Array.isArray(root)) {
    const item = root.find((x, i) => (typeof x === 'object' && x !== null && (x as { id?: unknown }).id === part) || String(i) === part)
    return item === undefined ? undefined : lookup(item, rest)
  }
  if (typeof root !== 'object' || root === null || !(part in root)) return undefined
  return lookup((root as Record<string, unknown>)[part], rest)
}

/** The node the inspector's forms edit while Bangla comes first. Sections, columns and text-less elements come back unchanged. */
export function swapTexts<T extends BuilderNode>(node: T): T {
  const base = baseValues(node)
  if (base.size === 0) return node
  const bnBefore = translationsOf(node).bn ?? {}
  let next = node as unknown as Element
  const bn: Record<string, string> = { ...bnBefore }
  for (const [key, english] of base) {
    const bangla = bnBefore[key]
    next = writeBase(next, key, bangla !== undefined && bangla !== '' ? bangla : english === null ? null : '')
    if (english !== null && english !== '') bn[key] = english
    else delete bn[key]
  }
  return withBn(next, bn) as unknown as T
}

/**
 * A change made on the swapped node, back to real texts. `original` is the real node the swapped
 * view was made from.
 */
export function unswapTexts<T extends BuilderNode>(changed: T, original: BuilderNode): T {
  const view = swapTexts(original)
  const viewMain = baseValues(view)
  const viewBox = translationsOf(view).bn ?? {}
  const realMain = baseValues(original)
  const realBn = translationsOf(original).bn ?? {}

  const main = baseValues(changed)
  if (main.size === 0 && realMain.size === 0) return changed
  const box = translationsOf(changed).bn ?? {}
  let next = changed as unknown as Element
  const bn: Record<string, string> = {}
  // Keys that are not texts (none today) pass through untouched.
  for (const [key, value] of Object.entries(box)) if (!main.has(key) && !realMain.has(key)) bn[key] = value

  for (const [key, shown] of main) {
    const english = box[key]
    const unchanged = viewMain.has(key) && viewMain.get(key) === shown && (viewBox[key] ?? undefined) === english
    if (unchanged) {
      next = writeBase(next, key, realMain.get(key) ?? null)
      if (realBn[key] !== undefined) bn[key] = realBn[key]!
      continue
    }
    const bangla = shown ?? ''
    if (bangla !== '') bn[key] = bangla
    const base = english !== undefined && english !== '' ? english : shown === null ? null : realMain.has(key) ? '' : bangla
    next = writeBase(next, key, base)
  }
  return withBn(next, bn) as unknown as T
}

/**
 * Problems keyed for the swapped view: a base text's problem shows on the English box, a Bangla
 * text's problem on the main field (`<key>` ↔ `translations.bn.<key>`; a wrapped section's
 * `config.<key>` too).
 */
export function swapErrors(errors: Record<string, string>, node: BuilderNode): Record<string, string> {
  const keys = [...baseValues(node).keys()]
  if (keys.length === 0) return errors
  const out: Record<string, string> = { ...errors }
  for (const key of keys) {
    const bnKey = `translations.bn.${key}`
    const base = errors[key] ?? errors[`config.${key}`]
    const bangla = errors[bnKey]
    delete out[key]
    delete out[`config.${key}`]
    delete out[bnKey]
    if (bangla !== undefined) {
      out[key] = bangla
      out[`config.${key}`] = bangla
    }
    if (base !== undefined) out[bnKey] = base
  }
  return out
}
