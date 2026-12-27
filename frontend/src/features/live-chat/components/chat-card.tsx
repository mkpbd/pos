import type { ReactNode } from 'react'
import { ImageIcon, PackageIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { statusBadge } from '@/features/web-orders/orders'
import { useI18n } from '@/i18n/use-i18n'
import type { ChatCard, ChatOrder, ChatProduct } from '@/storefront/live-chat/api'

/* LC1b: the cards of a live chat as staff see them: a product, an order's status, a picture. */

const BOX = 'flex w-72 max-w-full items-center gap-3 rounded-lg border bg-card p-2.5 text-sm'

export function ChatCardView({ card }: { card: ChatCard }) {
  const { t } = useI18n()
  if (card.type === 'image') {
    const { url, width, height } = card.image
    return (
      <a href={url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border bg-card focus-visible:outline-2">
        {/* The size is known before the picture is there, so nothing jumps. */}
        <img src={url} width={width} height={height} alt={t('liveChats.picture')} className="h-auto max-h-72 w-56 max-w-full object-contain" />
      </a>
    )
  }
  if (card.type === 'product') return card.product ? <ProductBox product={card.product} /> : <Gone>{t('liveChats.product.gone')}</Gone>
  return card.order ? <OrderBox order={card.order} /> : <Gone>{t('liveChats.order.gone')}</Gone>
}

const Gone = ({ children }: { children: ReactNode }) => <span className={`${BOX} text-muted-foreground`}>{children}</span>

/** Its picture, name and price now. */
export function ProductLine({ product }: { product: ChatProduct }) {
  const { t, money } = useI18n()
  return (
    <>
      {product.image_url ? (
        <img src={product.image_url} alt="" loading="lazy" className="size-12 shrink-0 rounded-md object-cover" />
      ) : (
        <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-md bg-muted"><ImageIcon className="size-5 text-muted-foreground" /></span>
      )}
      <span className="flex min-w-0 flex-col">
        <span className="line-clamp-2 font-medium">{product.name}</span>
        <span className="flex flex-wrap items-baseline gap-x-2">
          {money(product.price, product.currency)}{product.price_max && ` – ${money(product.price_max, product.currency)}`}
          {product.regular_price && <s className="text-xs text-muted-foreground">{money(product.regular_price, product.currency)}</s>}
          {!product.in_stock && <span className="text-xs text-destructive">{t('liveChats.product.soldOut')}</span>}
        </span>
      </span>
    </>
  )
}

const ProductBox = ({ product }: { product: ChatProduct }) => <span className={BOX}><ProductLine product={product} /></span>

function OrderBox({ order }: { order: Omit<ChatOrder, 'own'> }) {
  const { t, date } = useI18n()
  const status = statusBadge(order.status, order.fulfilment)
  return (
    <span className={BOX}>
      <PackageIcon aria-hidden className="size-6 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-col items-start gap-1">
        <span className="font-medium break-words">{t('liveChats.order.title', { number: order.number })}</span>
        <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant={status.variant}>{status.label}</Badge> {date(order.placed_at, { day: 'numeric', month: 'short', year: 'numeric' })}
        </span>
      </span>
    </span>
  )
}
