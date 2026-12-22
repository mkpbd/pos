import { useState, type FormEvent } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useSaveRoleMutation, type Role } from '@/features/roles/api'
import { roleDescription, roleName } from '@/features/roles/labels'
import { useI18n } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'

type Props = {
  /** The role to copy; null closes the dialog. */
  role: Role | null
  /** Permissions to give the copy (the matrix passes its current, possibly unsaved, column). */
  permissions: string[]
  onClose: () => void
}

/** AC2: "Copy role" — a new custom role with the same permissions, created with the existing create endpoint. */
export function CopyRoleDialog({ role, permissions, onClose }: Props) {
  return (
    <Dialog open={role !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" onInteractOutside={(e) => e.preventDefault()}>
        {role && <CopyRoleForm key={role.id} role={role} permissions={permissions} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function CopyRoleForm({ role, permissions, onClose }: { role: Role; permissions: string[]; onClose: () => void }) {
  const i18n = useI18n()
  const { t } = i18n
  const save = useSaveRoleMutation()
  const sourceName = roleName(i18n, role)
  const [name, setName] = useState(() => t('roles.matrix.copyName', { name: sourceName }))
  const [errors, setErrors] = useState<Record<string, string>>({})

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return setErrors({ name: 'roles.validation.required' })
    save.mutate(
      { input: { name: trimmed, description: roleDescription(i18n, role), permissions } },
      {
        onSuccess: (created) => {
          toast.success(t('roles.form.created', { name: created.name }))
          onClose()
        },
        onError: (error) => setErrors(fieldErrorMap(error)),
      },
    )
  }

  const otherError = Object.entries(errors).find(([key]) => key !== 'name')?.[1]

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('roles.matrix.copyTitle')}</DialogTitle>
        <DialogDescription>{t('roles.matrix.copyDescription', { name: sourceName })}</DialogDescription>
      </DialogHeader>
      <form id="copy-role-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
        <FormField label={t('roles.form.name')} error={errors.name}>
          <Input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} autoFocus />
        </FormField>
        {otherError && <p role="alert" className="text-sm text-destructive">{otherError}</p>}
      </form>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
        <Button type="submit" form="copy-role-form" disabled={save.isPending}>
          {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {t('roles.matrix.copyAction')}
        </Button>
      </DialogFooter>
    </>
  )
}
