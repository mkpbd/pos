import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ImageIcon, PackageIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useLocale } from '../i18n/locale'
import { formatPrice, formatPriceRange } from '../money'
import { orderStatusLabel } from '../orders/returns-api'
import type { ChatCard, ChatOrder, ChatProduct, LiveChatMessage } from './api'

/* LC1a / LC1b: the messages of a live chat, in the chat panel and in My account. */

export function Bubble({ mine, faded, children }: { mine: boolean; faded?: boolean; children: ReactNode }) {
  return (
    <p
      className={cn(
        'max-w-[88%] rounded-2xl px-4 py-2.5 leading-relaxed break-words whitespace-pre-wrap',
        mine ? 'rounded-br-sm bg-sf-accent text-sf-accent-foreground' : 'self-start rounded-bl-sm bg-sf-surface text-sf-heading',
        faded && 'opacity-70',
      )}
    >
      {children}
    </p>
  )
}

/** `onLeave`: a link of the message is followed. */
export function ChatMessage({ message, onLeave }: { message: LiveChatMessage; onLeave?: () => void }) {
  const { t, formatDateTime } = useLocale()
  const mine = message.role === 'shopper'
  const who = <span className="sr-only">{t(mine ? 'livechat.you' : 'livechat.staff')} </span>
  return (
    <li className={cn('flex flex-col gap-1', mine ? 'items-end' : 'items-start')}>
      {message.card && (
        <>
          {!message.text && who}
          <Card card={message.card} onLeave={onLeave} />
        </>
      )}
      {message.text && <Bubble mine={mine}>{who}{message.text}</Bubble>}
      <time dateTime={message.created_at} className="px-1 text-[0.6875rem] text-sf-text">{formatDateTime(message.created_at)}</time>
    </li>
  )
}

const BOX = 'flex w-72 max-w-full items-center gap-3 rounded-sf-card border border-sf-border bg-sf-surface p-2.5 text-sf-text'
const LINK = 'hover:border-sf-accent focus-visible:outline-2 focus-visible:outline-sf-accent'

function Card({ card, onLeave }: { card: ChatCard; onLeave?: () => void }) {
  const { t } = useLocale()
  if (card.type === 'image') return <Picture src={card.image.url} width={card.image.width} height={card.image.height} />
  if (card.type === 'product') return card.product ? <Product product={card.product} onLeave={onLeave} /> : <Gone>{t('livechat.product.gone')}</Gone>
  return card.order ? <Order order={card.order} onLeave={onLeave} /> : <Gone>{t('livechat.order.gone')}</Gone>
}

const Gone = ({ children }: { children: ReactNode }) => <span className={BOX}>{children}</span>

/** The size is known before the picture is there, so nothing jumps. */
function Picture({ src, width, height }: { src: string; width: number; height: number }) {
  const { t } = useLocale()
  return (
    <a href={src} target="_blank" rel="noreferrer" className={cn('block overflow-hidden rounded-sf-card border border-sf-border bg-sf-surface', LINK)}>
      <img src={src} width={width} height={height} alt={t('livechat.picture')} className="h-auto max-h-72 w-56 max-w-full object-contain" />
    </a>
  )
}

function Product({ product, onLeave }: { product: ChatProduct; onLeave?: () => void }) {
  const { t } = useLocale()
  return (
    <Link to={`/product/${product.slug}`} onClick={onLeave} className={cn(BOX, LINK)} data-testid="live-chat-product">
      {product.image_url ? (
        <img src={product.image_url} alt="" loading="lazy" className="size-16 shrink-0 rounded-md object-cover" />
      ) : (
        <span aria-hidden className="grid size-16 shrink-0 place-items-center rounded-md bg-sf-canvas"><ImageIcon className="size-6 text-sf-border" /></span>
      )}
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="line-clamp-2 font-semibold text-sf-heading">{product.name}</span>
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-bold text-sf-accent">{formatPriceRange(product.price, product.price_max ?? product.price, product.currency)}</span>
          {product.regular_price && <s className="text-xs"><span className="sr-only">{t('livechat.product.before')} </span>{formatPrice(product.regular_price, product.currency)}</s>}
        </span>
        {!product.in_stock && <span className="text-xs font-semibold text-sf-sale">{t('livechat.product.soldOut')}</span>}
      </span>
    </Link>
  )
}

function Order({ order, onLeave }: { order: ChatOrder; onLeave?: () => void }) {
  const { t, formatDate } = useLocale()
  const content = (
    <>
      <PackageIcon aria-hidden className="size-7 shrink-0 text-sf-accent" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-semibold break-words text-sf-heading">{t('livechat.order.title', { number: order.number })}</span>
        <span className="font-semibold text-sf-accent">{orderStatusLabel(t, order.status, order.status_label, order.fulfilment)}</span>
        <span className="text-xs">{t('livechat.order.placed', { date: formatDate(order.placed_at) })}</span>
      </span>
    </>
  )
  return order.own ? (
    <Link to={`/account/orders/${encodeURIComponent(order.number)}`} onClick={onLeave} className={cn(BOX, LINK)} data-testid="live-chat-order">{content}</Link>
  ) : (
    <span className={BOX} data-testid="live-chat-order">{content}</span>
  )
}
