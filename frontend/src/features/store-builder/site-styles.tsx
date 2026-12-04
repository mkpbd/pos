import { useState } from 'react'
import { Link } from 'react-router'
import { Loader2Icon, RocketIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import type { AdminMessageKey } from '@/i18n/types'
import { translate, useT } from '@/i18n/use-i18n'
import { GlobalStylesPanel } from '@/features/storefront/theme/global-styles'
import { productLayoutOf, PRODUCT_LAYOUT_KEYS, withProductLayout, type ProductLayout } from '@/features/storefront/theme/product-layout'
import { ProductLayoutFields } from '@/features/storefront/theme/product-layout-card'
import { useCurrentUserQuery } from '@/features/auth/api'
import { ThemePublishDialog } from '@/features/storefront/theme/theme-dialogs'
import { formatStoreTime } from './publishing/schedule-time'
import { ScheduleChip } from './publishing/status-chips'
import type { SiteStyles, SiteStylesStatus } from './use-site-styles'

/*
 * The Site styles drawer of the store builder (B3): the global styles panel on the theme draft
 * (state in ./use-site-styles.ts), with its save status and "Publish site styles".
 * P1b: the product page layout (theme `layout.product`: photos side, small photos, buy box in
 * view, details style) below it — the same draft, autosaved and published with the rest; the
 * canvas's product page samples follow it at once.
 * B11: "Publish site styles" opens the theme publish dialog (now or later, store time); a planned
 * publish shows as a chip in the header (details, change the time, cancel).
 */

const STATUS_TEXT: Record<Exclude<SiteStylesStatus, 'error'>, AdminMessageKey> = { idle: 'builderEditor.ss.idle', saving: 'builderEditor.save.saving', saved: 'builderEditor.ss.saved' }

/** Validation messages of `layout.product.*` by key. */
function productLayoutErrors(errors: Record<string, string>): Partial<Record<keyof ProductLayout, string>> {
  return Object.fromEntries(PRODUCT_LAYOUT_KEYS.flatMap((key) => (errors[`layout.product.${key}`] ? [[key, errors[`layout.product.${key}`]]] : [])))
}

/** The Site styles drawer (non-modal, so the page stays visible and the preview updates beside it). */
export function SiteStylesDrawer({ open, onOpenChange, styles, canPublish }: { open: boolean; onOpenChange: (open: boolean) => void; styles: SiteStyles; canPublish: boolean }) {
  const t = useT()
  const { settings, draft } = styles
  const unpublished = draft?.has_unpublished_changes === true || settings !== (draft?.settings ?? null)
  const timeZone = useCurrentUserQuery().data?.organization?.timezone
  const [publishOpen, setPublishOpen] = useState(false)
  return (
    <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
      <SheetContent
        side="right"
        className="w-[26rem] gap-0 p-0 sm:max-w-[26rem]"
        data-testid="site-styles-drawer"
        onInteractOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <SheetHeader className="border-b pr-12">
          <SheetTitle>{t('builderEditor.cmd.styles')}</SheetTitle>
          <SheetDescription>{t('builderEditor.ss.desc')}</SheetDescription>
          <p className="mt-1 text-xs text-muted-foreground" role="status" data-testid="site-styles-status">
            {styles.status === 'saving' && <Loader2Icon className="mr-1 inline size-3 animate-spin" aria-hidden />}
            {styles.status === 'error' ? <span className="text-destructive">{styles.message}</span> : t(STATUS_TEXT[styles.status])}
            {draft?.published ? ` ${t('builderEditor.ss.live', { number: String(draft.published.number) })}` : draft ? ` ${t('builderEditor.ss.notYet')}` : ''}
          </p>
          <div className="mt-1 empty:hidden">
            <ScheduleChip
              schedule={styles.schedule}
              timeZone={timeZone}
              canChange={canPublish}
              noun={t('builderEditor.ss.noun')}
              onCancel={async () => {
                if (await styles.cancelSchedule()) toast.success(translate('builderEditor.ss.cancelled', { time: formatStoreTime(styles.schedule?.publish_at, timeZone) }))
              }}
              onReschedule={() => setPublishOpen(true)}
            />
          </div>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {styles.loading ? (
            <p className="text-sm text-muted-foreground">{t('builderEditor.ss.loading')}</p>
          ) : styles.loadError || !settings ? (
            <p className="text-sm text-destructive">{t('builderEditor.ss.loadError')}</p>
          ) : (
            <>
              <GlobalStylesPanel settings={settings} onChange={styles.change} errors={styles.errors} variant="drawer" />
              <div className="mt-4 border-t pt-4" data-testid="site-styles-product-layout">
                <ProductLayoutFields
                  value={productLayoutOf(settings)}
                  onChange={(product) => styles.change(withProductLayout(settings, product))}
                  errors={productLayoutErrors(styles.errors)}
                  variant="drawer"
                />
              </div>
            </>
          )}
        </div>
        <div className="flex flex-col gap-2 border-t p-4">
          {canPublish ? (
            <Button type="button" onClick={() => setPublishOpen(true)} disabled={!settings || styles.publishing || !unpublished}>
              {styles.publishing ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <RocketIcon data-icon="inline-start" />}
              {unpublished ? t('builderEditor.ss.publish') : t('builderEditor.ss.isLive')}
            </Button>
          ) : (
            <p className="text-xs text-muted-foreground">{t('builderEditor.ss.noPermission')}</p>
          )}
          <p className="text-xs text-muted-foreground">
            {t('builderEditor.ss.themeNote')}{' '}
            <Link to="/storefront/theme" className="underline underline-offset-2">
              {t('builderEditor.ss.themePage')}
            </Link>
            {t('builderEditor.gp.end')}
          </p>
        </div>
      </SheetContent>
      <ThemePublishDialog
        open={publishOpen}
        onOpenChange={setPublishOpen}
        title={t('builderEditor.ss.publishTitle')}
        pending={styles.publishing}
        unsaved={false}
        onPublish={(note, options) =>
          void styles.publish(note, options).then((done) => {
            if (done) setPublishOpen(false)
          })
        }
        later={
          canPublish
            ? {
                timeZone,
                current: styles.schedule,
                onSchedule: (at, note) =>
                  void styles.scheduleLater(at, note).then((done) => {
                    if (!done) return
                    setPublishOpen(false)
                    toast.success(translate('builderEditor.ss.scheduled', { time: formatStoreTime(at, timeZone) }))
                  }),
              }
            : undefined
        }
      />
    </Sheet>
  )
}
