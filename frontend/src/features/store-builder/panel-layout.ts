/* B24c: the editor shell on laptop screens — the screen test and the inspector's folded state. */

/** Laptop screens (≤ 1366 px): Easy mode starts in phone view (B24a); the left panel hides after an insert (B24c). */
export const NARROW_SCREEN = '(max-width: 1366px)'

export const isNarrowScreen = () => typeof window !== 'undefined' && window.matchMedia?.(NARROW_SCREEN).matches === true

/** R13: tablet-sized windows (768–1279 px; smaller ones get the quick editor): the editor opens with the left panel closed. */
export const TABLET_WINDOW = '(max-width: 1279px)'

export const isTabletWindow = () => typeof window !== 'undefined' && window.matchMedia?.(TABLET_WINDOW).matches === true

const FOLDED_KEY = 'pos.builder.inspector-folded'

/** The inspector folded to a strip, remembered for the browser tab's session. */
export function readInspectorFolded(): boolean {
  try {
    return window.sessionStorage.getItem(FOLDED_KEY) === '1'
  } catch {
    return false
  }
}

export function writeInspectorFolded(folded: boolean): void {
  try {
    if (folded) window.sessionStorage.setItem(FOLDED_KEY, '1')
    else window.sessionStorage.removeItem(FOLDED_KEY)
  } catch {
    // Storage blocked: the choice lasts until the editor is left.
  }
}
