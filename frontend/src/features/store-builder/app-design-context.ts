import { createContext, useContext } from 'react'
import { en } from '@/i18n/en'
import type { AdminMessageKey, AdminTranslate } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'

/** U1: whether the editor holds the design of an admin page (no store theme, no store links, no motion, no audiences). */
export const AppDesignContext = createContext(false)

export const useAppDesign = () => useContext(AppDesignContext)

const say = (key: string) => `appDesigns.say.${key}`

/** The key that says it for an admin page where the usual words speak of a shop and its visitors. */
export const designKey = (key: AdminMessageKey, app: boolean): AdminMessageKey => (app && Object.hasOwn(en, say(key)) ? (say(key) as AdminMessageKey) : key)

/** `useT` for the editor's texts about who sees a design: shoppers of the store, or whoever opens the admin page. */
export function useDesignT(): AdminTranslate {
  const t = useT()
  const app = useAppDesign()
  return (key, vars) => t(designKey(key, app), vars)
}
