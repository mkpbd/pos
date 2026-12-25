import { SplitIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n/use-i18n'

/** CB1: "Edit each part separately": one element that holds a whole page (or form) taken apart. */
export function SplitButton({ text, onSplit }: { text: string; onSplit: () => void }) {
  const t = useT()
  return (
    <div className="flex flex-col items-start gap-2 rounded-md border bg-muted/40 p-3">
      <p className="text-sm">{text}</p>
      <Button type="button" size="sm" variant="outline" onClick={onSplit} data-testid="split-parts">
        <SplitIcon data-icon="inline-start" /> {t('builderForms.cb.split')}
      </Button>
    </div>
  )
}
