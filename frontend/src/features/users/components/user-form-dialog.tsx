import { useEffect } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { FormField, RequiredStar } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { passwordRule } from '@/features/auth/schemas'
import type { BranchSummary } from '@/features/auth/types'
import type { Role } from '@/features/roles/api'
import { useSaveUserMutation, type ManagedUser, type UserInput } from '@/features/users/api'
import { BranchRolesSection, PermissionOverridesSection } from '@/features/users/components/user-access-sections'
import { roleDescription, roleName } from '@/features/roles/labels'
import { useI18n } from '@/i18n/use-i18n'
import { handleFormError } from '@/lib/forms'

const baseSchema = z.object({
  name: z.string().trim().min(1, 'users.validation.required').max(255),
  email: z.email('users.validation.email'),
  phone: z.string().trim().max(32),
  status: z.enum(['active', 'inactive']),
  role_ids: z.array(z.string()).min(1, 'users.validation.roles'),
  branch_ids: z.array(z.string()),
  // AC1: branch id => role ids held there; permission => grant | deny.
  branch_roles: z.record(z.string(), z.array(z.string())),
  permission_overrides: z.record(z.string(), z.enum(['grant', 'deny'])),
})
const createSchema = baseSchema.extend({ password: passwordRule })
const editSchema = baseSchema.extend({ password: z.union([passwordRule, z.literal('')]) })
type Values = z.infer<typeof editSchema>
const FIELDS = ['name', 'email', 'phone', 'status', 'role_ids', 'branch_ids', 'password'] as const

function toValues(user: ManagedUser | null): Values {
  return {
    name: user?.name ?? '',
    email: user?.email ?? '',
    phone: user?.phone ?? '',
    status: user?.status ?? 'active',
    role_ids: user?.roles.map((r) => r.id) ?? [],
    branch_ids: user?.branch_ids ?? [],
    branch_roles: Object.fromEntries((user?.branch_roles ?? []).map((b) => [b.branch_id, b.role_ids])),
    permission_overrides: Object.fromEntries((user?.permission_overrides ?? []).map((o) => [o.permission, o.effect])),
    password: '',
  }
}

/** AC1: request shape — only branches the user stays a member of, without empty entries. */
function branchRolesInput(map: Values['branch_roles'], branchIds: string[]): NonNullable<UserInput['branch_roles']> {
  return Object.entries(map)
    .filter(([branchId, roleIds]) => roleIds.length > 0 && branchIds.includes(branchId))
    .map(([branchId, roleIds]) => ({ branch_id: branchId, role_ids: [...roleIds].sort() }))
    .sort((a, b) => a.branch_id.localeCompare(b.branch_id))
}

function overridesInput(map: Values['permission_overrides']): NonNullable<UserInput['permission_overrides']> {
  return Object.entries(map)
    .map(([permission, effect]) => ({ permission, effect }))
    .sort((a, b) => a.permission.localeCompare(b.permission))
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function toggle(list: string[], id: string, checked: boolean): string[] {
  return checked ? [...new Set([...list, id])] : list.filter((x) => x !== id)
}

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  user: ManagedUser | null
  roles: Role[]
  branches: BranchSummary[]
  /** The signed-in user cannot change their own roles or status. */
  isSelf: boolean
}

export function UserFormDialog({ open, onOpenChange, user, roles, branches, isSelf }: Props) {
  const i18n = useI18n()
  const { t, message } = i18n
  const save = useSaveUserMutation()
  const form = useForm<Values>({ resolver: zodResolver(user ? editSchema : createSchema), defaultValues: toValues(user) })
  const { errors } = form.formState
  const [roleIds, branchIds, status, branchRoles, overrides] = useWatch({
    control: form.control,
    name: ['role_ids', 'branch_ids', 'status', 'branch_roles', 'permission_overrides'],
  })

  useEffect(() => {
    if (open) form.reset(toValues(user))
  }, [open, user, form])

  const onSubmit = form.handleSubmit(({ password, phone, branch_roles, permission_overrides, ...values }) => {
    const input: Partial<UserInput> = {
      ...values,
      phone: phone || null,
      ...(password ? { password } : {}),
    }
    // AC1: sent only when set (new user) or changed (edit): absent keys leave the server's sets unchanged.
    const initial = toValues(user)
    const nextBranchRoles = branchRolesInput(branch_roles, values.branch_ids)
    const nextOverrides = overridesInput(permission_overrides)
    if (user ? !same(nextBranchRoles, branchRolesInput(initial.branch_roles, initial.branch_ids)) : nextBranchRoles.length > 0) {
      input.branch_roles = nextBranchRoles
    }
    if (user ? !same(nextOverrides, overridesInput(initial.permission_overrides)) : nextOverrides.length > 0) {
      input.permission_overrides = nextOverrides
    }
    if (isSelf) {
      delete input.status
      delete input.role_ids
      delete input.branch_roles
      delete input.permission_overrides
    }
    save.mutate(
      { id: user?.id, input },
      {
        onSuccess: (saved) => {
          toast.success(user ? t('users.form.updated', { name: saved.name }) : t('users.form.created', { name: saved.name }))
          onOpenChange(false)
        },
        onError: (error) => handleFormError(error, form.setError, FIELDS),
      },
    )
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{user ? t('users.edit', { name: user.name }) : t('users.new')}</DialogTitle>
          <DialogDescription>
            {user ? t('users.form.editDescription') : t('users.form.newDescription')}
          </DialogDescription>
        </DialogHeader>
        <form id="user-form" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
          <p className="-mb-2 text-sm text-muted-foreground sm:col-span-2">{t('common.requiredNote')}</p>
          <FormField label={t('users.form.name')} error={errors.name?.message} required>
            <Input autoComplete="off" {...form.register('name')} />
          </FormField>
          <FormField label={t('users.form.email')} error={errors.email?.message} required>
            <Input type="email" autoComplete="off" {...form.register('email')} />
          </FormField>
          <FormField label={t('users.form.phone')} error={errors.phone?.message}>
            <Input type="tel" {...form.register('phone')} />
          </FormField>
          <FormField label={user ? t('users.form.newPassword') : t('users.form.password')} error={errors.password?.message} hint={user ? t('users.form.keepPassword') : undefined} required={!user}>
            <Input type="password" autoComplete="new-password" {...form.register('password')} />
          </FormField>
          <FormField label={t('users.form.status')} error={errors.status?.message} hint={isSelf ? t('users.form.ownStatus') : undefined}>
            <Select value={status} onValueChange={(v) => form.setValue('status', v as Values['status'])} disabled={isSelf}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="active">{t('users.status.active')}</SelectItem>
                <SelectItem value="inactive">{t('users.status.inactive')}</SelectItem>
              </SelectContent>
            </Select>
          </FormField>

          <fieldset className="flex flex-col gap-2 sm:col-span-2" disabled={isSelf}>
            <legend className="mb-1 text-sm font-medium">{t('users.form.roles')}{!isSelf && <> <RequiredStar /></>} {isSelf && <span className="font-normal text-muted-foreground">{t('users.form.ownRoles')}</span>}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {roles.map((role) => (
                <div key={role.id} className="flex items-start gap-2 rounded-md border p-2">
                  <Checkbox
                    id={`role-${role.id}`}
                    checked={roleIds.includes(role.id)}
                    onCheckedChange={(checked) => form.setValue('role_ids', toggle(roleIds, role.id, checked === true), { shouldValidate: form.formState.isSubmitted })}
                  />
                  <Label htmlFor={`role-${role.id}`} className="flex flex-col items-start gap-0.5 font-normal">
                    <span className="font-medium">{roleName(i18n, role)}</span>
                    {role.description && <span className="text-xs text-muted-foreground">{roleDescription(i18n, role)}</span>}
                  </Label>
                </div>
              ))}
            </div>
            {errors.role_ids?.message && <p className="text-sm text-destructive">{message(errors.role_ids.message)}</p>}
          </fieldset>

          <fieldset className="flex flex-col gap-2 sm:col-span-2">
            <legend className="mb-1 text-sm font-medium">{t('users.form.branches')}</legend>
            <p className="text-xs text-muted-foreground">{t('users.form.branchesHint')}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {branches.map((branch) => (
                <div key={branch.id} className="flex items-center gap-2">
                  <Checkbox
                    id={`branch-${branch.id}`}
                    checked={branchIds.includes(branch.id)}
                    onCheckedChange={(checked) => form.setValue('branch_ids', toggle(branchIds, branch.id, checked === true))}
                  />
                  <Label htmlFor={`branch-${branch.id}`} className="font-normal">
                    {branch.name} <span className="text-muted-foreground">({branch.code})</span>
                  </Label>
                </div>
              ))}
            </div>
            {errors.branch_ids?.message && <p className="text-sm text-destructive">{message(errors.branch_ids.message)}</p>}
          </fieldset>

          <BranchRolesSection
            branches={branches.filter((b) => branchIds.includes(b.id))}
            roles={roles}
            value={branchRoles}
            onChange={(next) => form.setValue('branch_roles', next)}
            disabled={isSelf}
          />

          <PermissionOverridesSection
            value={overrides}
            onChange={(next) => form.setValue('permission_overrides', next)}
            disabled={isSelf}
          />
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button type="submit" form="user-form" disabled={save.isPending}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {user ? t('users.form.saveChanges') : t('users.form.create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
