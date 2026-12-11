/*
 * MB: the Menu element's "Edit menu items" / "New menu" dialog — the Online store → Menus editor
 * (tree, "Add to menu" palette, undo, save) inside the page builder. Loaded on demand.
 */

import { useCallback, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Loader2Icon } from 'lucide-react'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { MENU_LOCATION_LABELS, useMenuQuery, useMenusQuery, useSaveMenuMutation } from '@/features/storefront/api'
import { CreateMenuForm, MenuItemsEditor } from '@/features/storefront/components/menu-items-editor'
import { freeMenuLocations } from '@/features/storefront/menu-tree'
import type { DocumentContext } from '@/storefront/builder/types'
import { useT } from '@/i18n/use-i18n'
import { builderAdminKeys } from '../api'

const CREATE_FORM = 'builder-create-menu'

export function MenuItemsDialog({ menuId, context, canManage, onClose, onCreated, onSaved }: {
  /** The element's menu; null: make a new one. */
  menuId: string | null
  context: DocumentContext
  canManage: boolean
  onClose: () => void
  /** A new menu was made: the element shows it. */
  onCreated: (menuId: string) => void
  /** Its items were saved. */
  onSaved: (menuId: string) => void
}) {
  const t = useT()
  const queryClient = useQueryClient()
  const [createdId, setCreatedId] = useState<string | null>(null)
  const id = menuId ?? createdId
  const menu = useMenuQuery(id)
  const menus = useMenusQuery()
  const save = useSaveMenuMutation()
  const [dirty, setDirty] = useState(false)
  const [leaving, setLeaving] = useState(false)
  // The header's menu suggests the main navigation first, the footer's a footer column.
  const free = freeMenuLocations((menus.data ?? []).map((m) => m.location), context === 'footer')

  const saved = useCallback(
    (menuIdSaved: string) => {
      onSaved(menuIdSaved)
      // Pages draw the store's header and footer from the canvas context: they show the new items too.
      void queryClient.invalidateQueries({ queryKey: builderAdminKeys.canvasContext })
    },
    [onSaved, queryClient],
  )
  const close = () => (dirty ? setLeaving(true) : onClose())

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-5xl" data-testid="menu-items-dialog">
        <DialogHeader>
          <DialogTitle>{id === null ? t('builderForms.b4.menu.newMenu') : menu.data ? t('builderForms.b4.menu.dialogTitle', { name: menu.data.name }) : t('builderForms.b4.menu.editItems')}</DialogTitle>
          <DialogDescription>
            {id === null ? t('builderForms.b4.menu.newHint') : menu.data ? `${MENU_LOCATION_LABELS[menu.data.location]} · ${t('builderForms.b4.menu.shared')}` : t('builderForms.b4.menu.shared')}
          </DialogDescription>
        </DialogHeader>

        {id === null ? (
          menus.isPending ? (
            <LoadingState rows={2} label={t('builderInspector.menu.loading')} />
          ) : free.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('builderForms.b4.menu.noPlace')}</p>
          ) : (
            <CreateMenuForm
              formId={CREATE_FORM}
              locations={free}
              save={save}
              onCreated={(created) => {
                setCreatedId(created.id)
                onCreated(created.id)
              }}
            />
          )
        ) : menu.isPending ? (
          <LoadingState rows={4} label={t('storeAdmin.menus.loading')} />
        ) : menu.error ? (
          <ErrorState error={menu.error} onRetry={() => menu.refetch()} />
        ) : (
          <MenuItemsEditor key={menu.data.id} menu={menu.data} canManage={canManage} onSaved={(m) => saved(m.id)} onDirtyChange={setDirty} />
        )}

        {id === null && (
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" form={CREATE_FORM} disabled={save.isPending || free.length === 0}>
              {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {t('storeAdmin.menus.create')}
            </Button>
          </DialogFooter>
        )}

        <ConfirmDialog
          open={leaving}
          onOpenChange={setLeaving}
          title={t('builderForms.b4.menu.leaveTitle')}
          description={t('builderForms.b4.menu.leaveDescription')}
          confirmLabel={t('builderForms.b4.menu.leaveConfirm')}
          onConfirm={() => {
            setLeaving(false)
            onClose()
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
