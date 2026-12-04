import { translate } from '@/i18n/use-i18n'
import type { VersionEntry } from '../publishing-api'

/** "Eid sale" / "Version 3" / "Saved copy". */
export function entryTitle(entry: Pick<VersionEntry, 'kind' | 'number' | 'name'>): string {
  if (entry.name) return entry.name
  return entry.kind === 'version' && entry.number !== null ? translate('builderPanels.publish.versionNumber', { number: String(entry.number) }) : translate('builderPanels.publish.savedCopy')
}
