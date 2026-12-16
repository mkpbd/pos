import { create } from 'zustand'

/** Tailwind's `max-sm`: where the cards of a long page are folded. */
const PHONE = '(max-width: 639.98px)'
export const isPhone = () => window.matchMedia(PHONE).matches

type Folds = { open: Record<string, boolean>; setOpen: (id: string, open: boolean) => void }

/** The cards opened on phones (see FoldCard), kept until the admin is reloaded. */
export const useFolds = create<Folds>((set) => ({
  open: {},
  setOpen: (id, open) => set((state) => ({ open: { ...state.open, [id]: open } })),
}))

/** Opens the card (if it is one) and goes to it. */
export function jumpTo(id: string) {
  useFolds.getState().setOpen(id, true)
  // After the card has opened: the page may have been too short to scroll this far.
  requestAnimationFrame(() =>
    document.getElementById(id)?.scrollIntoView?.({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }),
  )
}

/** After a refused save: opens every card with a wrong field, so no message stays hidden, and goes to the first one. */
export function showFieldErrors() {
  requestAnimationFrame(() => {
    const errors = [...document.querySelectorAll('[data-fold] [aria-invalid="true"], [data-fold] p.text-destructive')]
    for (const error of errors) useFolds.getState().setOpen(error.closest('[data-fold]')!.id, true)
    requestAnimationFrame(() => errors[0]?.scrollIntoView?.({ block: 'center' }))
  })
}
