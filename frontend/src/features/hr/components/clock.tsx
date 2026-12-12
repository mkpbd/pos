import { useState } from 'react'
import { ClockIcon, LogInIcon, LogOutIcon } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenuItem, DropdownMenuLabel } from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useCan } from '@/features/auth/use-auth'
import { CLOCK_PERMISSIONS, dutyText, hhmm, todayText } from '@/features/hr/helpers'
import { useAttendanceSheetQuery, useClockMutation, useMyClockQuery, type MyClock } from '@/features/hr/api'
import { PinPad } from '@/features/pos/components/pin-pad'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { useSessionStore } from '@/stores/session-store'


function useClockAction() {
  const t = useT()
  const clock = useClockMutation()
  // mutateAsync: the user menu closes (unmounting this) before the answer arrives; the toast still shows.
  const run = (input: { action: 'in' | 'out'; pin?: string; employee_id?: string }, name: string, onDone?: () => void, onFail?: () => void) =>
    void clock.mutateAsync(input).then(
      (day) => {
        const time = hhmm(input.action === 'in' ? day.clock_in_at : day.clock_out_at)
        toast.success(t(input.action === 'in' ? 'hr.clock.doneIn' : 'hr.clock.doneOut', { name, time }))
        onDone?.()
      },
      (err: unknown) => {
        toast.error(errorMessage(err))
        onFail?.()
      },
    )
  return { run, pending: clock.isPending }
}

/** User menu: today's status and Clock in / out for a user linked to an employee (fetched while the menu is open). */
export function ClockMenuItems({ open }: { open: boolean }) {
  const t = useT()
  const can = useCan()
  const mine = useMyClockQuery(open && CLOCK_PERMISSIONS.some(can))
  const { run, pending } = useClockAction()
  const data: MyClock | undefined = mine.data
  const employee = data?.employee
  if (!employee) return null
  const today = data.today ?? null
  const inNow = !!today?.clock_in_at && !today.clock_out_at

  return (
    <>
      <DropdownMenuLabel className="flex items-center gap-2 text-xs font-normal text-muted-foreground">
        <ClockIcon className="size-3.5" aria-hidden /> {todayText(t, today)}
      </DropdownMenuLabel>
      {!today?.clock_in_at && (
        <DropdownMenuItem disabled={pending} onSelect={() => run({ action: 'in' }, employee.name)}><LogInIcon /> {t('hr.clock.in')}</DropdownMenuItem>
      )}
      {inNow && (
        <DropdownMenuItem disabled={pending} onSelect={() => run({ action: 'out' }, employee.name)}><LogOutIcon /> {t('hr.clock.out')}</DropdownMenuItem>
      )}
    </>
  )
}

/** Till: clock yourself, or (attendance.manage) another linked employee of this branch with their PIN. */
export function ClockDialog({ onClose }: { onClose: () => void }) {
  const t = useT()
  const can = useCan()
  const branchId = useSessionStore((s) => s.activeBranchId)
  const canOthers = can('attendance.manage') && can('attendance.view')
  const mine = useMyClockQuery()
  const sheet = useAttendanceSheetQuery(branchId, mine.data?.date ?? '', canOthers && !!mine.data)
  const { run, pending } = useClockAction()
  const [employeeId, setEmployeeId] = useState('')
  const [action, setAction] = useState<'in' | 'out'>('in')
  const [pin, setPin] = useState('')
  const me = mine.data?.employee
  const today = mine.data?.today ?? null
  const others = (sheet.data?.rows ?? []).filter((r) => r.employee.linked && r.employee.id !== me?.id)
  const chosen = others.find((r) => r.employee.id === employeeId)

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !pending) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('hr.clock.title')}</DialogTitle>
          <DialogDescription>{t('hr.clock.description')}</DialogDescription>
        </DialogHeader>
        {mine.isPending ? (
          <LoadingState rows={2} />
        ) : (
          <div className="flex flex-col gap-6">
            {me ? (
              <section className="flex flex-col gap-2" aria-label={t('hr.clock.me')}>
                <p className="text-sm"><span className="font-medium">{me.name}</span> · {todayText(t, today)}</p>
                {mine.data?.duty && <p className="text-xs text-muted-foreground">{t('hr.sheet.duty')}: {dutyText(t, mine.data.duty)}</p>}
                <div className="flex gap-2">
                  <Button disabled={pending || !!today?.clock_in_at} onClick={() => run({ action: 'in' }, me.name, onClose)}><LogInIcon data-icon="inline-start" /> {t('hr.clock.in')}</Button>
                  <Button variant="outline" disabled={pending || !today?.clock_in_at || !!today.clock_out_at} onClick={() => run({ action: 'out' }, me.name, onClose)}><LogOutIcon data-icon="inline-start" /> {t('hr.clock.out')}</Button>
                </div>
              </section>
            ) : (
              !canOthers && <EmptyState title={t('hr.clock.notLinked')} />
            )}
            {canOthers && (
              <section className="flex flex-col gap-3" aria-label={t('hr.clock.someone')}>
                <h3 className="text-sm font-medium">{t('hr.clock.someone')}</h3>
                <div className="flex flex-wrap gap-2">
                  <Select value={employeeId} onValueChange={(v) => { setEmployeeId(v); setPin('') }}>
                    <SelectTrigger className="w-52" aria-label={t('hr.col.employee')}><SelectValue placeholder={t('hr.clock.chooseEmployee')} /></SelectTrigger>
                    {/* Focus stays off the trigger, so the keyboard's digits go to the PIN pad (a closed Select would take them as type-ahead). */}
                    <SelectContent onCloseAutoFocus={(e) => e.preventDefault()}>{others.map((r) => <SelectItem key={r.employee.id} value={r.employee.id}>{r.employee.name}</SelectItem>)}</SelectContent>
                  </Select>
                  <Select value={action} onValueChange={(v) => setAction(v as 'in' | 'out')}>
                    <SelectTrigger className="w-32" aria-label={t('hr.clock.action')}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="in">{t('hr.clock.in')}</SelectItem>
                      <SelectItem value="out">{t('hr.clock.out')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {chosen && (
                  <PinPad
                    value={pin}
                    onChange={setPin}
                    pending={pending}
                    label={t('hr.clock.theirPin', { name: chosen.employee.name })}
                    submitLabel={action === 'in' ? t('hr.clock.in') : t('hr.clock.out')}
                    onSubmit={(p) => run({ action, employee_id: chosen.employee.id, pin: p }, chosen.employee.name, onClose, () => setPin(''))}
                  />
                )}
              </section>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
