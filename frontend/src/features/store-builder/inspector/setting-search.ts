/*
 * U3 "Find a setting": what the inspector offers for the selected item, read from its own fields
 * (so a new form is found without a list to keep). The tabs mark their content with
 * `data-setting-tab`, the collapsible groups with `data-setting-group` (and other words for what is
 * in them, `data-setting-words`), the design controls their label with `data-setting-label`.
 *
 * Not found on purpose: fields of a list's items (one "Title" per slide) and the options of a choice.
 */

export type SettingTab = 'content' | 'style' | 'advanced'

export type Setting = {
  /** Unique in the panel: tab, group and label. */
  key: string
  tab: SettingTab
  /** The title of the collapsible group it is in. */
  group: string | null
  label: string
  /** The group itself (its title was found, or a word for what is in it). */
  isGroup: boolean
  /** Other words the group is found by. */
  words: string
}

type Found = { setting: Setting; element: HTMLElement }

const NAMED = 'label, legend, [data-setting-label], [role="group"][aria-label], [role="radiogroup"][aria-label], :is(input, select, textarea, [role="switch"], [role="combobox"], [role="slider"])[aria-label]'
const FOCUSABLE = 'input:not([type=hidden]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [contenteditable="true"], [role="combobox"], [tabindex]:not([tabindex="-1"])'

const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim()
/** For comparing: lower case, and one spelling of colour. */
const fold = (text: string) => clean(text).toLowerCase().replaceAll('colour', 'color')

/** A label's own words: a switch's label may hold its explanation too. */
function labelText(element: HTMLElement): string {
  const all = clean(element.textContent)
  if (all.length <= 60) return all
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const own = clean(walker.currentNode.parentElement?.textContent)
    if (clean(walker.currentNode.textContent) !== '') return own.length <= 60 ? own : clean(walker.currentNode.textContent).slice(0, 60)
  }
  return ''
}

const isOption = (element: HTMLElement) => element.closest('[role="radiogroup"]') !== null && element.getAttribute('role') !== 'radiogroup'
const holdsRadio = (element: HTMLElement) => element.querySelector('input[type="radio"], [role="radio"]') !== null

function collect(root: HTMLElement): Found[] {
  const found = new Map<string, Found>()
  const add = (setting: Omit<Setting, 'key'>, element: HTMLElement) => {
    const key = `${setting.tab}|${setting.group ?? ''}|${setting.isGroup ? '' : fold(setting.label)}`
    if (!found.has(key)) found.set(key, { setting: { ...setting, key }, element })
  }
  for (const panel of root.querySelectorAll<HTMLElement>('[data-setting-tab]')) {
    const tab = panel.dataset.settingTab as SettingTab
    // The groups first: a group's title is above its fields.
    for (const section of panel.querySelectorAll<HTMLElement>('[data-setting-group]')) {
      const label = section.dataset.settingGroup!
      add({ tab, group: label, label, isGroup: true, words: section.dataset.settingWords ?? '' }, section)
    }
    const elements = [...panel.querySelectorAll<HTMLElement>(NAMED)].filter((element) => !element.closest('[data-item-id], [data-setting-skip]') && !isOption(element))
    const visible: { group: string | null; text: string }[] = []
    const read = (element: HTMLElement, label: string) => {
      const group = element.closest<HTMLElement>('[data-setting-group]')?.dataset.settingGroup ?? null
      if (label !== '') add({ tab, group, label, isGroup: false, words: '' }, element)
      return group
    }
    const byText = (element: HTMLElement) => element.matches('label, legend, [data-setting-label]')
    for (const element of elements.filter(byText)) {
      if (element.tagName === 'LABEL' && holdsRadio(element)) continue
      const text = labelText(element)
      visible.push({ group: read(element, text), text: fold(text) })
    }
    // Then what only has a spoken name; not the parts of a labelled control ("Width: slider").
    for (const element of elements.filter((e) => !byText(e))) {
      const isBox = element.matches('[role="group"], [role="radiogroup"]')
      if (!isBox && element.closest('[role="group"][aria-label]')) continue
      const label = clean(element.getAttribute('aria-label'))
      const group = element.closest<HTMLElement>('[data-setting-group]')?.dataset.settingGroup ?? null
      if (visible.some((v) => v.group === group && v.text !== '' && fold(label).includes(v.text))) continue
      read(element, label)
    }
  }
  return [...found.values()]
}

/** Everything that can be found in the panel now, in its order: per tab the groups, then the fields. */
export const settingsIn = (root: HTMLElement): Setting[] => collect(root).map((found) => found.setting)

export const MAX_RESULTS = 12

/** The settings a query finds, best first: the label starts with it, a word does, it is in it, a group by another word. */
export function findSettings(settings: readonly Setting[], query: string, max = MAX_RESULTS): Setting[] {
  const words = fold(query).split(' ').filter(Boolean)
  if (words.length === 0) return []
  const text = words.join(' ')
  const rank = (setting: Setting): number | null => {
    const label = fold(setting.label)
    if (label.startsWith(text)) return 0
    const parts = label.split(/[\s/(&-]+/)
    if (words.every((word) => parts.some((part) => part.startsWith(word)))) return 1
    if (words.every((word) => label.includes(word))) return 2
    if (setting.isGroup) {
      const others = fold(setting.words).split(' ')
      return words.every((word) => label.includes(word) || others.some((other) => other.startsWith(word))) ? 1.5 : null
    }
    // "hover shadow": one word names the group, another the field.
    const group = fold(setting.group ?? '')
    return words.some((word) => label.includes(word)) && words.every((word) => label.includes(word) || group.includes(word)) ? 3 : null
  }
  return settings
    .map((setting, index) => ({ setting, index, rank: rank(setting) }))
    .filter((hit): hit is typeof hit & { rank: number } => hit.rank !== null)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, max)
    .map((hit) => hit.setting)
}

/** The control a found name belongs to. */
function controlOf(element: HTMLElement): HTMLElement {
  const target = element.getAttribute('for')
  const byId = target ? element.ownerDocument.getElementById(target) : null
  if (byId) return byId
  if (element.matches(FOCUSABLE)) return element
  const inside = element.querySelector<HTMLElement>(FOCUSABLE)
  if (inside) return inside
  // A label beside its control: the first one after the label's row.
  const row = element.closest<HTMLElement>('[data-slot="control-label"]') ?? element
  const after = [...(row.parentElement?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].find((control) => row.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING && !row.contains(control))
  return after ?? element
}

/**
 * One attempt to go to a setting. `waiting`: its closed group was opened (try again once it has
 * rendered); `none`: not there (yet).
 */
export function goToSetting(root: HTMLElement, setting: Setting): 'done' | 'waiting' | 'none' {
  const section = setting.group === null ? null : [...root.querySelectorAll<HTMLElement>(`[data-setting-tab="${setting.tab}"] [data-setting-group]`)].find((el) => el.dataset.settingGroup === setting.group)
  if (setting.group !== null && !section) return 'none'
  const toggle = section?.querySelector<HTMLElement>(':scope > h3 > button[aria-expanded]')
  if (toggle?.getAttribute('aria-expanded') === 'false') {
    toggle.click()
    return 'waiting'
  }
  const element = setting.isGroup ? toggle : collect(root).find((found) => found.setting.key === setting.key)?.element
  if (!element) return 'none'
  const control = setting.isGroup ? element : controlOf(element)
  // A locked item's fields can't take the focus: it is shown all the same.
  control.scrollIntoView?.({ block: setting.isGroup ? 'start' : 'center' })
  control.focus({ preventScroll: true })
  return 'done'
}

/** Tries for a few frames (the tab and the group open first; a form may still be loading); returns a cancel function. */
export function goToSettingSoon(root: () => HTMLElement | null, setting: Setting, frames = 30): () => void {
  let left = frames
  let handle = 0
  const step = () => {
    const el = root()
    if (el && goToSetting(el, setting) === 'done') return
    left -= 1
    if (left > 0) handle = requestAnimationFrame(step)
  }
  handle = requestAnimationFrame(step)
  return () => cancelAnimationFrame(handle)
}
