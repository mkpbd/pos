import { useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useCodLookupMutation, type LookupResult } from '@/features/cod-remittances/api'
import { MAX_STATEMENT_VALUES, reasonLabel, statementValues } from '@/features/cod-remittances/remittances'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { sumDecimals } from '@/lib/money'

/**
 * CR1: paste the courier's statement (order or tracking numbers, or a CSV column); each value
 * is checked on the server against the remittance rules, and the orders that can be paid are
 * ticked in one go. The lines that match nothing or cannot be paid are listed with why.
 */
export function StatementDialog({ courierId, open, onOpenChange, onApply }: { courierId: string; open: boolean; onOpenChange: (open: boolean) => void; onApply: (ids: string[]) => void }) {
  const { t, money } = useI18n()
  const lookup = useCodLookupMutation()
  const [text, setText] = useState('')
  const [results, setResults] = useState<LookupResult[] | null>(null)
  const values = statementValues(text)
  const ok = (results ?? []).filter((r) => r.reason === 'ok' && r.order_id)
  const okIds = [...new Set(ok.map((r) => r.order_id as string))]
  const problems = (results ?? []).filter((r) => r.reason !== 'ok')

  const close = (next: boolean) => {
    if (!next && lookup.isPending) return
    if (!next) {
      setText('')
      setResults(null)
    }
    onOpenChange(next)
  }
  const check = () => {
    if (values.length === 0 || lookup.isPending) return
    lookup.mutate(
      { courierId, values },
      { onSuccess: setResults, onError: (e) => toast.error(errorMessage(e)) },
    )
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('cod.statement.title')}</DialogTitle>
          <DialogDescription>{t('cod.statement.description')}</DialogDescription>
        </DialogHeader>
        {results === null ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cod-statement">{t('cod.statement.label')}</Label>
            <Textarea id="cod-statement" rows={8} className="font-mono text-sm" value={text} onChange={(e) => setText(e.target.value)} placeholder={'WEB-000101\nWEB-000102\nDT12345678'} />
            <p className="text-xs text-muted-foreground" aria-live="polite">{t('cod.statement.found', { count: values.length, max: MAX_STATEMENT_VALUES })}</p>
          </div>
        ) : (
          <div className="flex flex-col gap-3 text-sm" data-testid="statement-results">
            <p>
              <span className="font-medium">{t('cod.statement.matched', { count: okIds.length })}</span>
              {ok.length > 0 && <> · <span className="font-mono">{money(sumOk(ok))}</span></>}
            </p>
            {problems.length > 0 && (
              <div className="flex flex-col gap-1">
                <p className="font-medium text-destructive">{t('cod.statement.problems', { count: problems.length })}</p>
                <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto" aria-label={t('cod.statement.problemList')}>
                  {problems.map((r) => (
                    <li key={r.value} className="flex flex-wrap items-center justify-between gap-2 border-b py-1 last:border-0">
                      <span className="font-mono">{r.value}{r.number && r.number !== r.value && <span className="text-muted-foreground"> → {r.number}</span>}</span>
                      <Badge variant="outline">{reasonLabel(r.reason)}</Badge>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          {results === null ? (
            <>
              <Button variant="outline" onClick={() => close(false)} disabled={lookup.isPending}>{t('common.cancel')}</Button>
              <Button onClick={check} disabled={values.length === 0 || lookup.isPending}>
                {lookup.isPending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
                {t('cod.statement.check')}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => setResults(null)}>{t('cod.statement.edit')}</Button>
              <Button
                onClick={() => {
                  onApply(okIds)
                  close(false)
                }}
                disabled={okIds.length === 0}
              >
                {t('cod.statement.apply', { count: okIds.length })}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function sumOk(rows: LookupResult[]): string {
  const seen = new Set<string>()
  const amounts: string[] = []
  for (const r of rows) {
    if (!r.order_id || seen.has(r.order_id) || !r.amount) continue
    seen.add(r.order_id)
    amounts.push(r.amount)
  }
  return sumDecimals(amounts, 2)
}
