import type { ReactNode } from 'react'
import { Navigate } from 'react-router'
import { PageHeader } from '@/components/common/page-header'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { HR_TABS } from '@/features/hr/sections'
import { useT } from '@/i18n/use-i18n'


/** Header and HR section tabs shared by every HR page. */
export function HrPage({ title, description, actions, children }: { title: string; description?: string; actions?: ReactNode; children: ReactNode }) {
  const t = useT()
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={title} description={description} actions={actions} />
      <SectionTabs tabs={HR_TABS} label={t('hr.sections')} />
      {children}
    </div>
  )
}

/** /hr: the first HR tab the user's permissions open (My payslips, open to everyone, only failing that). */
export function HrRedirect() {
  const can = useCan()
  const allowed = HR_TABS.filter((x) => !x.permission || (Array.isArray(x.permission) ? x.permission.some(can) : can(x.permission)))
  const tab = allowed.find((x) => x.permission) ?? allowed[0]
  return <Navigate to={tab?.to ?? '/profile'} replace />
}

/** The user's branches (`all` adds an "All branches" choice with the value ''). */
export function BranchSelect({ value, onChange, label, all = false, className = 'w-48', required }: { value: string; onChange: (id: string) => void; label: string; all?: boolean; className?: string; required?: boolean }) {
  const me = useAuth()
  const t = useT()
  const ALL = '__all'
  return (
    <Select value={value === '' && all ? ALL : value} onValueChange={(v) => onChange(v === ALL ? '' : v)}>
      <SelectTrigger className={className} aria-label={label} aria-required={required || undefined}><SelectValue placeholder={t('hr.chooseBranch')} /></SelectTrigger>
      <SelectContent>
        {all && <SelectItem value={ALL}>{t('hr.allBranches')}</SelectItem>}
        {me.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}
