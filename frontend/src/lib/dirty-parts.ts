import { createContext, useCallback, useContext, useEffect, useState } from 'react'

type Report = (key: string, dirty: boolean) => void

/**
 * UX-OS-04: a page of several forms, each with its own Save, shares one leave guard. The page
 * provides the reporter; each form reports whether it has unsaved changes under its own key.
 */
export const DirtyPartsContext = createContext<Report | null>(null)

/** The page side: whether any of its forms is dirty, and the reporter to provide to them. */
export function useDirtyParts(): { dirty: boolean; report: Report } {
  const [parts, setParts] = useState<Record<string, boolean>>({})
  const report = useCallback<Report>((key, dirty) => setParts((p) => (!!p[key] === dirty ? p : { ...p, [key]: dirty })), [])
  return { dirty: Object.values(parts).some(Boolean), report }
}

/** The form side: tells the page, when one listens, whether this form has unsaved changes. */
export function useReportDirty(key: string, dirty: boolean) {
  const report = useContext(DirtyPartsContext)
  useEffect(() => {
    report?.(key, dirty)
  }, [report, key, dirty])
  // A form that goes away (a card re-keyed after saving) holds nothing unsaved any more.
  useEffect(() => () => report?.(key, false), [report, key])
}
