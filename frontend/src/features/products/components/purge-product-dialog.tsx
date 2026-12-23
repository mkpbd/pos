import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { useDeleteProductPermanentlyMutation, useProductPurgeCheckQuery } from '@/features/products/api'
import { useT } from '@/i18n/use-i18n'
import { errorMessage } from '@/i18n/api-errors'

type Props = {
  /** The product to delete; null keeps the dialog closed. */
  product: { id: string; name: string; archived_at: string | null } | null
  onClose: () => void
  onDeleted: () => void
  /** Offered instead when the product cannot go (an active product: archive it). */
  onArchive?: () => void
}

/**
 * PD1: "Delete permanently" asks the server first. A product that was never used is deleted after
 * one confirmation; one with sales, stock or other records is explained in the dialog (and can be
 * archived from there) instead of failing after the click. The delete itself still checks again.
 */
export function PurgeProductDialog({ product, onClose, onDeleted, onArchive }: Props) {
  const t = useT()
  const check = useProductPurgeCheckQuery(product?.id ?? null)
  const purge = useDeleteProductPermanentlyMutation()
  if (!product) return null

  // A failed check falls back to the plain question: the delete answers for itself.
  const reason = check.data && !check.data.deletable ? (check.data.reason ?? 'other') : null
  const archiveInstead = reason && onArchive && !product.archived_at ? onArchive : null

  const del = () =>
    purge.mutate(product.id, {
      onSuccess: () => {
        toast.success(t('products.purge.done', { name: product.name }))
        onDeleted()
      },
      onError: (e) => {
        onClose()
        toast.error(errorMessage(e))
      },
    })

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !purge.isPending && onClose()}
      title={reason ? t('products.purge.blockedTitle', { name: product.name }) : t('products.purge.title', { name: product.name })}
      description={
        check.isPending ? (
          t('products.purge.checking')
        ) : reason ? (
          <>
            {t(`products.purge.blocked.${reason}`)} {t(product.archived_at ? 'products.purge.blockedArchived' : 'products.purge.blockedArchive')}
          </>
        ) : (
          t('products.purge.description')
        )
      }
      confirmLabel={reason ? (archiveInstead ? t('products.purge.archiveInstead') : t('common.close')) : t('products.purge.confirm')}
      destructive={!reason}
      pending={check.isPending || purge.isPending}
      onConfirm={reason ? (archiveInstead ?? onClose) : del}
    />
  )
}
