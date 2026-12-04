import { ApiError } from '@/lib/api/client'
import type { ExportFormat } from '@/features/exports/lists'
import { translate } from '@/i18n/use-i18n'

const FORMAT_NAME: Record<ExportFormat, string> = { xlsx: 'Excel', pdf: 'PDF', csv: 'CSV' }

function count(value: unknown): string | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN
  return Number.isFinite(n) ? n.toLocaleString('en-US') : null
}

/** Toast text for a failed export, by the server's error code (falls back to its message), in the language on screen. */
export function exportErrorMessage(error: unknown, format: ExportFormat): string {
  if (!(error instanceof ApiError)) return translate('exports.error.failed')

  switch (error.code) {
    case 'EXPORT_TOO_LARGE': {
      const limit = count(error.details.limit)
      const rows = count(error.details.rows)
      const size = rows ? translate('exports.error.rows', { rows }) : translate('exports.error.tooLong')
      const cap = limit ? translate('exports.error.limit', { format: FORMAT_NAME[format], limit }) : translate('exports.error.noLimit', { format: FORMAT_NAME[format] })
      return translate('exports.error.tooLarge', { size, cap })
    }
    case 'PDF_UNAVAILABLE':
      return translate('exports.error.pdf')
    case 'NETWORK_ERROR':
      return translate('exports.error.network')
  }

  if (error.status === 403) return translate('exports.error.forbidden')
  if (error.status === 429) return translate('exports.error.tooMany')
  if (error.status === 401) return translate('exports.error.expired')
  if (error.code === 'INVALID_RESPONSE') return translate('exports.error.noFile')
  return error.message || translate('exports.error.failed')
}
