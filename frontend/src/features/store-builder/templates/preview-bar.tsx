import { EyeIcon, Loader2Icon, PlusIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n/use-i18n'

/**
 * B24c: above the canvas while a template is previewed on it — what is shown, Insert (one
 * normal insert, one undo step) and Cancel (nothing changes).
 */
export function TemplatePreviewBar({ name, pending, onInsert, onCancel }: { name: string; pending: boolean; onInsert: () => void; onCancel: () => void }) {
  const t = useT()
  return (
    <div role="region" aria-label={t('builderChecks.templates.previewBar')} data-testid="template-preview-bar" className="flex h-11 shrink-0 items-center gap-2 border-b bg-primary/5 px-3">
      <EyeIcon className="size-4 shrink-0 text-primary" aria-hidden />
      <p className="min-w-0 flex-1 truncate text-sm" aria-live="polite">
        {t('builderChecks.templates.previewing', { name })}
      </p>
      <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={onCancel}>
        {t('builderChecks.templates.previewCancel')}
      </Button>
      <Button type="button" size="sm" disabled={pending} onClick={onInsert}>
        {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <PlusIcon aria-hidden />}
        {t('builderChecks.templates.previewInsert')}
      </Button>
    </div>
  )
}
