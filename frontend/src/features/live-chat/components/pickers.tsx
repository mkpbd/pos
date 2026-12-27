import { useState, type ReactNode } from 'react'
import { PackageIcon, TagIcon } from 'lucide-react'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ProductLine } from '@/features/live-chat/components/chat-card'
import { useChatOrdersQuery, useChatProductsQuery, type ChatOrderChoice, type ChatProductChoice, type LiveChatRow } from '@/features/live-chat/api'
import { statusBadge } from '@/features/web-orders/orders'
import { useI18n, useT } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'

/* LC1b: what staff put in an answer: a product of the store, an order of this person. Asked for only while open. */

function Picker({ icon, label, children }: { icon: ReactNode; label: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm">{icon} {label}</Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 max-w-[calc(100vw-2rem)] p-0" align="start" side="top">{open && children(() => setOpen(false))}</PopoverContent>
    </Popover>
  )
}

export function ProductPicker({ onPick }: { onPick: (product: ChatProductChoice) => void }) {
  const t = useT()
  return (
    <Picker icon={<TagIcon data-icon="inline-start" />} label={t('liveChats.product')}>
      {(close) => <Products onPick={(product) => { onPick(product); close() }} />}
    </Picker>
  )
}

function Products({ onPick }: { onPick: (product: ChatProductChoice) => void }) {
  const t = useT()
  const [search, setSearch] = useState('')
  const { data = [], isFetching } = useChatProductsQuery(useDebouncedValue(search.trim(), 250))
  return (
    <Command shouldFilter={false} label={t('liveChats.product.search')}>
      <CommandInput placeholder={t('liveChats.product.search')} value={search} onValueChange={setSearch} />
      <CommandList>
        <CommandEmpty>{t(isFetching ? 'liveChats.product.searching' : 'liveChats.product.none')}</CommandEmpty>
        <CommandGroup>
          {data.map((product) => <CommandItem key={product.id} value={product.id} onSelect={() => onPick(product)}><ProductLine product={product} /></CommandItem>)}
        </CommandGroup>
      </CommandList>
    </Command>
  )
}

export function OrderPicker({ chat, onPick }: { chat: LiveChatRow; onPick: (order: ChatOrderChoice) => void }) {
  const t = useT()
  return (
    <Picker icon={<PackageIcon data-icon="inline-start" />} label={t('liveChats.order')}>
      {(close) => <Orders chat={chat} onPick={(order) => { onPick(order); close() }} />}
    </Picker>
  )
}

function Orders({ chat, onPick }: { chat: LiveChatRow; onPick: (order: ChatOrderChoice) => void }) {
  const { t, money, date } = useI18n()
  const { data, error, refetch } = useChatOrdersQuery(chat.id)
  return (
    <div className="flex max-h-96 flex-col overflow-y-auto text-sm">
      {/* Anyone can type a phone number: the shopper gets only the status and the end of the number. */}
      {!chat.signed_in && <p role="note" className="border-b bg-muted/50 p-3 text-xs">{t('liveChats.order.guest', { phone: chat.phone ?? '—' })}</p>}
      {data ? (
        data.length === 0 ? (
          <p className="p-3 text-muted-foreground">{t('liveChats.order.none')}</p>
        ) : (
          <ul aria-label={t('liveChats.order.list')} className="p-1">
            {data.map((order) => {
              const status = statusBadge(order.status, order.fulfilment)
              return (
                <li key={order.id}>
                  <button type="button" onClick={() => onPick(order)} className="flex w-full flex-col gap-1 rounded-md px-2 py-2 text-left hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2">
                    <span className="flex w-full items-center justify-between gap-2"><span className="font-medium">{order.number}</span> <Badge variant={status.variant}>{status.label}</Badge></span>
                    <span className="text-xs text-muted-foreground">{date(order.placed_at, { day: 'numeric', month: 'short', year: 'numeric' })} · {money(order.total, order.currency)}</span>
                    <span className="w-full truncate text-xs text-muted-foreground">{order.items.join(', ')}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <div className="p-3"><LoadingState rows={3} label={t('liveChats.order.loading')} /></div>
      )}
    </div>
  )
}
