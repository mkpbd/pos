import { useSyncExternalStore } from 'react'
import type { DarkMode } from './types'

/*
 * D1: dark mode on the store. `<html data-sf-dark="auto|toggle">` turns it on (storefront.css follows
 * the device's `prefers-color-scheme`); in `toggle` mode the shopper's own choice from the header
 * switch is `<html data-sf-scheme="dark|light">`, remembered in this browser (localStorage, per
 * store address). Off sets neither attribute: today's light store.
 *
 * No flash of the wrong scheme: the Laravel shell writes data-sf-dark on <html> and storefront.css
 * paints from it with pure CSS, before any script; the app entry (main.tsx) applies a saved choice
 * before React renders (no inline script, so the store's Content-Security-Policy stays as it is).
 */

export type ColorScheme = 'light' | 'dark'

export const SCHEME_KEY = 'sf-color-scheme'
const DARK_QUERY = '(prefers-color-scheme: dark)'

/** The shopper's saved choice; null when none (or storage is blocked). */
export function readSavedScheme(): ColorScheme | null {
  try {
    const value = window.localStorage.getItem(SCHEME_KEY)
    return value === 'dark' || value === 'light' ? value : null
  } catch {
    return null
  }
}

function prefersDark(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches
}

const listeners = new Set<() => void>()
const notify = () => {
  for (const listener of listeners) listener()
}

/** App entry: a saved choice on a toggle store, before React renders (the shell set data-sf-dark). */
export function applySavedScheme(root: HTMLElement = document.documentElement): void {
  const saved = root.getAttribute('data-sf-dark') === 'toggle' ? readSavedScheme() : null
  if (saved) root.setAttribute('data-sf-scheme', saved)
}

/**
 * The store's dark mode on `root`: data-sf-dark (auto / toggle) and, in toggle mode, the saved
 * choice. Returns a function that removes both again.
 */
export function applyDarkMode(root: HTMLElement, mode: DarkMode): () => void {
  if (mode === 'off') root.removeAttribute('data-sf-dark')
  else root.setAttribute('data-sf-dark', mode)
  const saved = mode === 'toggle' ? readSavedScheme() : null
  if (saved) root.setAttribute('data-sf-scheme', saved)
  else root.removeAttribute('data-sf-scheme')
  notify()
  return () => {
    root.removeAttribute('data-sf-dark')
    root.removeAttribute('data-sf-scheme')
  }
}

/** The scheme the store shows now: the shopper's choice, else the device's. */
export function currentScheme(root: HTMLElement = document.documentElement): ColorScheme {
  const chosen = root.getAttribute('data-sf-scheme')
  if (chosen === 'dark' || chosen === 'light') return chosen
  return root.hasAttribute('data-sf-dark') && prefersDark() ? 'dark' : 'light'
}

/** The header switch: shows `scheme` now and remembers it in this browser. */
export function chooseScheme(scheme: ColorScheme, root: HTMLElement = document.documentElement): void {
  root.setAttribute('data-sf-scheme', scheme)
  try {
    window.localStorage.setItem(SCHEME_KEY, scheme)
  } catch {
    // Storage blocked or full: the choice lasts for this page.
  }
  notify()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const media = typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null
  media?.addEventListener?.('change', listener)
  return () => {
    listeners.delete(listener)
    media?.removeEventListener?.('change', listener)
  }
}

/** The scheme the store shows, kept current (header switch, device setting). */
export function useColorScheme(): ColorScheme {
  return useSyncExternalStore(subscribe, () => currentScheme(), () => 'light')
}
