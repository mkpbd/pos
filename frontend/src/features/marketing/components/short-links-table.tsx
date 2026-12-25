import { useState } from 'react'
import { Link } from 'react-router'
import { CopyIcon, PencilIcon, QrCodeIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { useItemWords } from '@/components/common/page-part-context'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useDeleteShortLinkMutation, type ShortLink } from '@/features/marketing/api'
import { copyText } from '@/features/marketing/clipboard'
import { QrDialog } from '@/features/marketing/components/qr-dialog'
import { ShortLinkDialog } from '@/features/marketing/components/short-link-dialog'
import { formatCount, sourceLabel } from '@/features/marketing/marketing'
import { formatDateTime } from '@/features/web-orders/orders'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

/** Short links with copy, QR, edit and delete; `showCampaign` off on a campaign's own page. */
export function ShortLinksTable({ links, showCampaign = true }: { links: ShortLink[]; showCampaign?: boolean }) {
  const t = useT()
  const words = useItemWords()
  const me = useAuth()
  const canManage = useCan()('marketing.manage')
  const remove = useDeleteShortLinkMutation()
  const [editing, setEditing] = useState<ShortLink | null>(null)
  const [qr, setQr] = useState<ShortLink | null>(null)
  const [removing, setRemoving] = useState<ShortLink | null>(null)
  const timeZone = me.organization?.timezone

  return (
    <>
      <div className="overflow-x-auto rounded-md border">
        <Table aria-label={words('heading', t('marketing.links.table'))}>
          <TableHeader>
            <TableRow>
              <TableHead column="link">{t('marketing.links.link')}</TableHead>
              <TableHead column="opens" className="hidden md:table-cell">{t('marketing.links.opens')}</TableHead>
              {showCampaign && <TableHead column="campaign" className="hidden lg:table-cell">{t('marketing.campaign')}</TableHead>}
              <TableHead column="shared_on" className="hidden sm:table-cell">{t('marketing.links.sharedOn')}</TableHead>
              <TableHead column="clicks" className="text-right">{t('marketing.links.clicks')}</TableHead>
              <TableHead column="actions" className="w-0"><span className="sr-only">{t('marketing.actions')}</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {links.map((l) => (
              <TableRow key={l.id} data-testid={`short-link-${l.code}`}>
                <TableCell column="link">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-medium">/go/{l.code}</span>
                    {!l.active && <Badge variant="outline">{t('marketing.links.off')}</Badge>}
                  </div>
                  {l.url ? <div className="font-mono text-xs break-all text-muted-foreground">{l.url}</div> : <div className="text-xs text-muted-foreground">{t('marketing.links.noDomain')}</div>}
                </TableCell>
                <TableCell column="opens" className="hidden font-mono text-xs break-all md:table-cell">{l.target_path}</TableCell>
                {showCampaign && (
                  <TableCell column="campaign" className="hidden text-sm lg:table-cell">
                    {l.campaign ? <Link to={`/marketing/campaigns/${l.campaign.id}`} className="underline-offset-4 hover:underline">{l.campaign.name}</Link> : <span className="text-muted-foreground">—</span>}
                  </TableCell>
                )}
                <TableCell column="shared_on" className="hidden text-sm sm:table-cell">{l.utm.source || l.utm.medium ? sourceLabel(l.utm.source, l.utm.medium) : <span className="text-muted-foreground">—</span>}</TableCell>
                <TableCell column="clicks" className="text-right">
                  <span className="font-mono">{formatCount(l.clicks)}</span>
                  {l.last_clicked_at && <div className="text-xs whitespace-nowrap text-muted-foreground">{t('marketing.links.last', { date: formatDateTime(l.last_clicked_at, timeZone) })}</div>}
                </TableCell>
                <TableCell column="actions">
                  <div className="flex justify-end gap-1">
                    <Button variant="ghost" size="icon-sm" aria-label={t('marketing.links.copyOf', { code: l.code })} disabled={!l.url} onClick={() => l.url && void copyText(l.url)}><CopyIcon /></Button>
                    <Button variant="ghost" size="icon-sm" aria-label={t('marketing.links.qrOf', { code: l.code })} disabled={!l.url} onClick={() => setQr(l)}><QrCodeIcon /></Button>
                    {canManage && (
                      <>
                        <Button variant="ghost" size="icon-sm" aria-label={t('marketing.links.editOf', { code: l.code })} onClick={() => setEditing(l)}><PencilIcon /></Button>
                        <Button variant="ghost" size="icon-sm" aria-label={t('marketing.links.deleteOf', { code: l.code })} onClick={() => setRemoving(l)}><Trash2Icon /></Button>
                      </>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {editing && <ShortLinkDialog key={editing.id} link={editing} onClose={() => setEditing(null)} />}
      {qr?.url && <QrDialog url={qr.url} code={qr.code} onClose={() => setQr(null)} />}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={t('marketing.links.delete.title', { code: removing?.code ?? '' })}
        description={t('marketing.links.delete.description')}
        confirmLabel={t('marketing.delete')}
        pending={remove.isPending}
        onConfirm={() =>
          removing &&
          remove.mutate(removing.id, {
            onSuccess: () => toast.success(t('marketing.links.deleted', { code: removing.code })),
            onError: (e) => toast.error(errorMessage(e)),
            onSettled: () => setRemoving(null),
          })
        }
      />
    </>
  )
}
