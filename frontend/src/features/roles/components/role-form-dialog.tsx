import { useEffect } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useSaveRoleMutation, type PermissionGroup, type Role } from '@/features/roles/api'
import { permissionDescription, permissionModule, roleName } from '@/features/roles/labels'
import { useI18n } from '@/i18n/use-i18n'
import { handleFormError } from '@/lib/forms'

const schema = z.object({
  name: z.string().trim().min(1, 'roles.validation.required').max(100),
  description: z.string().trim().max(255),
  permissions: z.array(z.string()),
})
type Values = z.infer<typeof schema>

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  role: Role | null
  catalog: PermissionGroup[]
  /** Built-in roles are shown read-only. */
  readOnly: boolean
}

export function RoleFormDialog({ open, onOpenChange, role, catalog, readOnly }: Props) {
  const i18n = useI18n()
  const { t, message } = i18n
  const save = useSaveRoleMutation()
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { name: '', description: '', permissions: [] } })
  const { errors } = form.formState
  const selected = useWatch({ control: form.control, name: 'permissions' })

  useEffect(() => {
    if (open) form.reset({ name: role?.name ?? '', description: role?.description ?? '', permissions: role?.permissions ?? [] })
  }, [open, role, form])

  const setPermissions = (names: string[], checked: boolean) => {
    const next = new Set(selected)
    names.forEach((n) => (checked ? next.add(n) : next.delete(n)))
    form.setValue('permissions', [...next].sort())
  }

  const onSubmit = form.handleSubmit((values) =>
    save.mutate(
      { id: role?.id, input: { ...values, description: values.description || null } },
      {
        onSuccess: (saved) => {
          toast.success(role ? t('roles.form.updated', { name: saved.name }) : t('roles.form.created', { name: saved.name }))
          onOpenChange(false)
        },
        onError: (error) => handleFormError(error, form.setError, ['name', 'description', 'permissions']),
      },
    ),
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{readOnly ? role && roleName(i18n, role) : role ? t('roles.edit', { name: role.name }) : t('roles.new')}</DialogTitle>
          <DialogDescription>
            {readOnly ? t('roles.form.readOnly') : t('roles.form.newDescription')}
          </DialogDescription>
        </DialogHeader>
        <form id="role-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <fieldset disabled={readOnly} className="grid gap-4 sm:grid-cols-2">
            {!readOnly && <p className="-mb-2 text-sm text-muted-foreground sm:col-span-2">{t('common.requiredNote')}</p>}
            <FormField label={t('roles.form.name')} error={errors.name?.message} required={!readOnly}>
              <Input {...form.register('name')} />
            </FormField>
            <FormField label={t('roles.form.description')} error={errors.description?.message}>
              <Textarea rows={1} {...form.register('description')} />
            </FormField>
          </fieldset>

          <div className="flex flex-col gap-3">
            <p className="text-sm font-medium">{t('roles.form.permissions')} <span className="font-normal text-muted-foreground">{t('roles.form.selected', { count: selected.length })}</span></p>
            {errors.permissions?.message && <p className="text-sm text-destructive">{message(errors.permissions.message)}</p>}
            {catalog.map((group) => {
              const names = group.permissions.map((p) => p.name)
              const all = names.every((n) => selected.includes(n))
              const some = !all && names.some((n) => selected.includes(n))

              return (
                <fieldset key={group.module} disabled={readOnly} className="rounded-md border p-3">
                  <legend className="flex items-center gap-2 px-1">
                    <Checkbox
                      id={`group-${group.module}`}
                      checked={all ? true : some ? 'indeterminate' : false}
                      onCheckedChange={(checked) => setPermissions(names, checked === true)}
                      aria-label={t('roles.form.allOf', { group: permissionModule(i18n, group.module) })}
                    />
                    <Label htmlFor={`group-${group.module}`} className="font-semibold">{permissionModule(i18n, group.module)}</Label>
                  </legend>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {group.permissions.map((p) => (
                      <div key={p.name} className="flex items-start gap-2">
                        <Checkbox id={`perm-${p.name}`} checked={selected.includes(p.name)} onCheckedChange={(checked) => setPermissions([p.name], checked === true)} />
                        <Label htmlFor={`perm-${p.name}`} className="flex flex-col items-start gap-0.5 font-normal">
                          <span>{permissionDescription(i18n, p)}</span>
                          <span className="font-mono text-xs text-muted-foreground">{p.name}</span>
                        </Label>
                      </div>
                    ))}
                  </div>
                </fieldset>
              )
            })}
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{readOnly ? t('common.close') : t('common.cancel')}</Button>
          {!readOnly && (
            <Button type="submit" form="role-form" disabled={save.isPending}>
              {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {role ? t('roles.form.saveChanges') : t('roles.form.create')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
