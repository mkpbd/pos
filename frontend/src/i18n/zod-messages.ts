import type { MessageVars } from '@/lib/i18n/types'
import type { AdminMessageKey } from './types'
import { translate } from './use-i18n'

/**
 * BN2b: a zod message in the language on screen when the form is checked, for schemas whose
 * messages are read as text (tests, toasts): `z.string().min(1, say('catalog.required'))`.
 * English gives exactly the text the schema had before.
 */
export const say = (key: AdminMessageKey, vars?: MessageVars) => ({ error: () => translate(key, vars) })
