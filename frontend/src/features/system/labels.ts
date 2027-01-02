import type { ComponentProps } from 'react'
import type { Badge } from '@/components/ui/badge'
import { enumLabel } from '@/i18n/labels'
import { currentI18n, translate } from '@/i18n/use-i18n'

type BadgeVariant = NonNullable<ComponentProps<typeof Badge>['variant']>

/** Codes with a fix worth spelling out (shown under the title); the texts are `system.hint.<code>`. */
const HINTED = new Set(['APP_DEBUG_ON', 'MAIL_NOT_SENDING', 'BACKUPS_DISABLED', 'BACKUP_NOT_OFFSITE', 'BACKUP_FILES_FAILED', 'MIGRATIONS_PENDING', 'PERMISSIONS_MISSING', 'WEB_APP_OLD', 'DEMO_ACCOUNTS', 'SCHEDULER_STALE', 'QUEUE_STALE', 'QUEUE_SYNC_IN_PRODUCTION', 'DISK_LOW'])

/** Plain words per status-report warning code (`system.warning.<code>`); null for a code this app does not know, whose server message is shown instead. */
export function warningTitle(code: string): string | null {
  const { t } = currentI18n()
  const title = enumLabel(t, 'system.warning', code, '')
  return title === '' ? null : title
}

/** What to do about it, for codes where the fix is not obvious. */
export function warningHint(code: string): string | null {
  return HINTED.has(code) ? enumLabel(currentI18n().t, 'system.hint', code, '') || null : null
}

export type StatusLabel = { label: string; variant: BadgeVariant }

const STATUS_VARIANT: Record<string, BadgeVariant> = {
  ok: 'success',
  fail: 'destructive',
  stale: 'warning',
  warn: 'warning',
  sync: 'info',
  disabled: 'outline',
  unknown: 'secondary',
}

/** One badge vocabulary for every check: ok / fail / stale / unknown / sync / warn / disabled. */
export function statusLabel(status: string): StatusLabel {
  const variant = STATUS_VARIANT[status]
  return variant ? { label: enumLabel(currentI18n().t, 'system.status', status), variant } : { label: status, variant: 'secondary' }
}

const BACKUP_VARIANT: Record<string, BadgeVariant> = { running: 'info', succeeded: 'success', failed: 'destructive' }

export function backupStatusLabel(status: string): StatusLabel {
  const variant = BACKUP_VARIANT[status]
  return variant ? { label: enumLabel(currentI18n().t, 'system.backupStatus', status), variant } : { label: status, variant: 'secondary' }
}

export function offsiteLabel(status: string | null): string {
  if (status === 'succeeded') return translate('system.offsite.succeeded')
  if (status === 'failed') return translate('system.offsite.failed')
  return translate('system.offsite.none')
}

export function verifyLabel(status: string | null, mode: string | null): StatusLabel {
  if (status === 'passed') return { label: translate(mode === 'restore' ? 'system.verify.restorePassed' : 'system.verify.passed'), variant: 'success' }
  if (status === 'failed') return { label: translate('system.verify.failed'), variant: 'destructive' }
  return { label: translate('system.verify.none'), variant: 'outline' }
}

/** "login_activities" → "Login activities" (a table name, shown as it is in both languages). */
export function tableLabel(table: string): string {
  const words = table.replace(/_/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const ERROR_VARIANT: Record<string, BadgeVariant> = { open: 'destructive', resolved: 'success', ignored: 'secondary' }

export function errorStatusLabel(status: string): StatusLabel {
  const variant = ERROR_VARIANT[status]
  return variant ? { label: enumLabel(currentI18n().t, 'system.errorStatus', status), variant } : { label: status, variant: 'secondary' }
}

/** "App\Modules\Sales\Foo" → "Foo" (the full class is shown next to it). */
export function shortClass(name: string): string {
  return name.split('\\').pop() || name
}
