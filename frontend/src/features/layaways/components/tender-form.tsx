import { PlusIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { emptyTender, type TenderRow } from '@/features/layaways/tenders'
import { methodLabel, walletLabel } from '@/i18n/labels'
import { useI18n } from '@/i18n/use-i18n'
import { MOBILE_WALLETS, MONEY_METHODS, type MobileWallet, type MoneyMethod } from '@/lib/payment-methods'

/** LAY1: money in (deposits) or out (refunds) on a layaway — drawer methods only, no stored value. */

const METHODS = Object.keys(MONEY_METHODS) as MoneyMethod[]
const WALLETS = Object.keys(MOBILE_WALLETS) as MobileWallet[]

export function TenderForm({ rows, onChange, idPrefix, allowEmpty = false }: { rows: TenderRow[]; onChange: (rows: TenderRow[]) => void; idPrefix: string; /** Zero rows is a valid state (nothing to pay). */ allowEmpty?: boolean }) {
  const { t } = useI18n()
  const set = (i: number, patch: Partial<TenderRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  return (
    <div className="flex flex-col gap-3">
      {rows.map((r, i) => (
        <div key={i} className="grid gap-2 rounded-md border p-2 sm:grid-cols-[1fr_1fr_auto]" data-testid="layaway-tender">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-method-${i}`}>{t('layaways.tender.method')}</Label>
            <Select value={r.method} onValueChange={(v) => set(i, { method: v as MoneyMethod, wallet: '' })}>
              <SelectTrigger id={`${idPrefix}-method-${i}`} className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{METHODS.map((m) => <SelectItem key={m} value={m}>{methodLabel(t, m)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-amount-${i}`}>{t('layaways.tender.amount')}</Label>
            <Input id={`${idPrefix}-amount-${i}`} inputMode="decimal" className="font-mono" value={r.amount} onChange={(e) => set(i, { amount: e.target.value })} />
          </div>
          <div className="flex items-end">
            {(rows.length > 1 || allowEmpty) && (
              <Button type="button" variant="ghost" size="icon" aria-label={t('layaways.tender.remove')} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                <XIcon />
              </Button>
            )}
          </div>
          {r.method === 'mobile_banking' && (
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor={`${idPrefix}-wallet-${i}`}>{t('layaways.tender.wallet')}</Label>
              <Select value={r.wallet || undefined} onValueChange={(v) => set(i, { wallet: v as MobileWallet })}>
                <SelectTrigger id={`${idPrefix}-wallet-${i}`} className="w-full"><SelectValue placeholder={t('common.wallet.choose')} /></SelectTrigger>
                <SelectContent>{WALLETS.map((w) => <SelectItem key={w} value={w}>{walletLabel(t, w)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          {r.method !== 'cash' && (
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor={`${idPrefix}-reference-${i}`}>{t('layaways.tender.reference')}</Label>
              <Input id={`${idPrefix}-reference-${i}`} placeholder={t('pay.referencePlaceholder')} value={r.reference} onChange={(e) => set(i, { reference: e.target.value })} />
            </div>
          )}
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => onChange([...rows, emptyTender()])}>
        <PlusIcon data-icon="inline-start" /> {t('layaways.tender.add')}
      </Button>
    </div>
  )
}
