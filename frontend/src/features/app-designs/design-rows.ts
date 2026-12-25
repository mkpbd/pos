import { useMemo } from 'react'
import type { AdminMessageKey } from '@/i18n/types'
import { useI18n } from '@/i18n/use-i18n'
import type { AppDesignEntry } from './api'
import type { AppPageDefinition } from './define-page'
import { pageAddress } from './record-address'
import { appPage } from './registry'

/** A page that can be designed, with its design if it has one and its name in the reader's language. */
export type DesignRow = { entry: AppDesignEntry; page: AppPageDefinition; name: string; /** U5b: a window: the name of the page it is opened from. */ of?: string }

/** The server's list of pages with their names; one this version of the app does not know cannot be designed with it. */
export function useDesignRows(entries: readonly AppDesignEntry[] | undefined): DesignRow[] {
  const { t, locale } = useI18n()
  return useMemo(
    () =>
      (entries ?? []).flatMap<DesignRow>((entry) => {
        const page = appPage(entry.page)
        const nameOf = ({ title }: AppPageDefinition) => (typeof title === 'string' ? t(title) : title[locale])
        const host = appPage(page?.window?.page)
        return page ? [{ entry, page, name: nameOf(page), ...(host && { of: nameOf(host) }) }] : []
      }),
    [entries, t, locale],
  )
}

/** The rows by the part of the admin their page is in, in the list's own order. */
export function groupRows(rows: readonly DesignRow[]): [AdminMessageKey, DesignRow[]][] {
  const groups = new Map<AdminMessageKey, DesignRow[]>()
  for (const row of rows) groups.set(row.page.group, [...(groups.get(row.page.group) ?? []), row])
  return [...groups]
}

/** Whether its design can be opened from a list: a page of one record gets its first one from an open record. */
export const canOpenDesign = ({ entry, page }: DesignRow, organization: string) => entry.document !== null || pageAddress(page, organization) !== null
