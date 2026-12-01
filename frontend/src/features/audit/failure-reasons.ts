import { translate } from '@/i18n/use-i18n'
import type { AdminMessageKey } from '@/i18n/types'

/** Sign-in failure reasons with a wording of their own (G1a, BN1: in the current language); others are shown as their code in words. */
const LABELS: Record<string, AdminMessageKey> = {
  invalid_two_factor: 'profile.failure.invalid_two_factor',
  account_locked: 'profile.failure.account_locked',
  invalid_credentials: 'profile.failure.invalid_credentials',
  account_inactive: 'profile.failure.account_inactive',
  organization_suspended: 'profile.failure.organization_suspended',
}

export function failureReasonLabel(reason: string | null): string {
  if (!reason) return translate('profile.failure.failed')
  const known = LABELS[reason]
  if (known) return translate(known)
  const text = reason.replaceAll('_', ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}
