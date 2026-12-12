import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api/client'

/** HR3a duty roster: shifts and the week grid (backend RosterController, routes under /hr). */

export type Shift = {
  id: string
  branch_id: string | null
  name: string
  code: string
  starts_at: string
  ends_at: string
  break_minutes: number
  work_minutes: number
  /** Ends the next day (e.g. 22:00–06:00). */
  crosses_midnight: boolean
  color: string | null
  is_active: boolean
}

export type ShiftInput = {
  name: string
  code: string
  starts_at: string
  ends_at: string
  break_minutes: number
  color: string | null
  branch_id: string | null
  is_active: boolean
}

export type RosterKind = 'shift' | 'off'
export type RosterCell = { kind: RosterKind; shift_id: string | null; note: string | null }
/** `day`: holiday / weekly_off from the calendar, null = a working day. */
export type RosterDay = { date: string; day: 'holiday' | 'weekly_off' | null; holiday: string | null }
export type RosterDefaults = { work_starts_at: string; work_hours_per_day: string; weekly_off_days: number[] }

export type RosterRow = {
  employee: { id: string; code: string; name: string; name_bn: string | null; designation: string | null; joined_on: string; left_on: string | null }
  cells: Record<string, RosterCell>
  totals: { shift_days: number; off_days: number; hours: string }
}

export type RosterGrid = {
  branch_id: string
  from: string
  to: string
  defaults: RosterDefaults
  days: RosterDay[]
  shifts: Shift[]
  rows: RosterRow[]
}

/** One cell to write; kind null clears it (back to the HR settings). */
export type RosterCellInput = { employee_id: string; date: string; kind: RosterKind | null; shift_id?: string | null; note?: string | null }

export type CopyRosterInput = { branch_id: string; source_from: string; source_to: string; target_from: string; target_to: string; overwrite: boolean }

export type MyRosterDay = RosterDay & { employed: boolean; kind: RosterKind | null; shift: Shift | null; note: string | null }
export type MyRoster = { employee: { id: string; code: string; name: string; branch_id: string }; from: string; to: string; defaults: RosterDefaults; days: MyRosterDay[] }

export const rosterKeys = {
  shifts: (branchId: string) => ['hr', 'shifts', branchId] as const,
  grid: (branchId: string, from: string, to: string) => ['hr', 'roster', branchId, from, to] as const,
  mine: (from: string) => ['hr', 'my-roster', from] as const,
}

export const rosterPrintPath = (branchId: string, from: string, to: string) =>
  `/hr/roster/print?${new URLSearchParams({ branch_id: branchId, from, to }).toString()}`

/** Roster writes change the grid, My roster and (HR3b) attendance: refresh everything under /hr. */
function useInvalidateHr() {
  const queryClient = useQueryClient()
  return () => void queryClient.invalidateQueries({ queryKey: ['hr'] })
}

/** Shifts usable at a branch ('' = every shift the user can see). */
export function useShiftsQuery(branchId: string, enabled = true) {
  return useQuery({
    queryKey: rosterKeys.shifts(branchId),
    queryFn: ({ signal }) => api.get<Shift[]>('/hr/shifts', { signal, query: branchId ? { branch_id: branchId } : {} }).then((r) => r.data),
    enabled,
  })
}

export function useSaveShiftMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: ShiftInput }) =>
      (id ? api.put<Shift>(`/hr/shifts/${id}`, input) : api.post<Shift>('/hr/shifts', input)).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useDeleteShiftMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({ mutationFn: (id: string) => api.delete(`/hr/shifts/${id}`), onSuccess: invalidate })
}

export function useRosterQuery(branchId: string, from: string, to: string) {
  return useQuery({
    queryKey: rosterKeys.grid(branchId, from, to),
    queryFn: ({ signal }) => api.get<RosterGrid>('/hr/roster', { signal, query: { branch_id: branchId, from, to } }).then((r) => r.data),
    enabled: branchId !== '',
  })
}

export function useSaveRosterMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({
    mutationFn: ({ branchId, cells }: { branchId: string; cells: RosterCellInput[] }) =>
      api.put<RosterGrid>('/hr/roster', { branch_id: branchId, cells }).then((r) => ({ grid: r.data, changed: Number((r.meta as { changed?: number }).changed ?? 0) })),
    onSuccess: invalidate,
  })
}

export function useCopyRosterMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({
    mutationFn: (input: CopyRosterInput) => api.post<{ created: number; updated: number; skipped: number }>('/hr/roster/copy', input).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useMyRosterQuery(from: string) {
  return useQuery({
    queryKey: rosterKeys.mine(from),
    queryFn: ({ signal }) => api.get<MyRoster>('/hr/me/roster', { signal, query: { from } }).then((r) => r.data),
    retry: false,
  })
}
