import { useEffect, useState, type ReactNode } from 'react'
import { ChevronLeftIcon, ChevronRightIcon, PauseIcon, PlayIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MenuLink } from '../components/menu-link'
import { useLocale } from '../i18n/locale'
import { useStoreLayout } from '../theme'
import type { StoreBanner, StoreSection } from '../types'
import { bannerFallbackClass } from './banner-colors'
import { BannerPicture, BannerScrim, BannerText, SaleBannerText } from './banner-content'
import { bannerHasText, heroBannerRatios, phoneBannerRatio } from './banner-shape'

type Props = { section: Extract<StoreSection, { type: 'hero_slider' }> }

const JUSTIFY = { left: 'justify-start', center: 'justify-center', right: 'justify-end' } as const

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** The hero in the theme's `hero_style`: full-width slides (`full`, `sale`) or editorial tiles (`tiles`). */
export function HeroSlider({ section }: Props) {
  const { hero_style: style } = useStoreLayout()
  if (style === 'tiles') return <HeroTiles section={section} />
  return <HeroCarousel section={section} sale={style === 'sale'} />
}

/**
 * Full-width slides. Autoplay (if configured) pauses on hover and keyboard focus, can be
 * stopped with a button (WCAG 2.2.2), and is off for visitors who prefer reduced motion.
 * `sale` (classic): left-aligned heavy UPPERCASE headline with every button of the slide.
 */
function HeroCarousel({ section, sale }: Props & { sale: boolean }) {
  const { banners, config } = section
  const { t } = useLocale()
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(() => config.autoplay_seconds > 0 && banners.length > 1 && !prefersReducedMotion())
  const [hovered, setHovered] = useState(false)
  const count = banners.length
  const current = Math.min(index, count - 1)

  useEffect(() => {
    if (!playing || hovered || count < 2) return
    const timer = window.setTimeout(() => setIndex((i) => (i + 1) % count), config.autoplay_seconds * 1000)
    return () => window.clearTimeout(timer)
  }, [playing, hovered, count, current, config.autoplay_seconds])

  const go = (next: number) => setIndex((next + count) % count)
  /*
   * Phones and tablets (below 1024 px): every slide shows its whole picture in the picture's own
   * shape (never cropped), with the slide's text and buttons in a band below it instead of over it.
   * Phones get the phone picture, tablets the computer one, each in its own shape. The slides share
   * one grid cell, so the box is as tall as the tallest slide. From 1024 px: the fixed height with
   * the text over the picture, as before.
   */
  const large = config.height === 'large'
  const boxed = config.width === 'boxed'

  return (
    <Boxed on={boxed}>
    <section
      aria-roledescription="carousel"
      aria-label={section.title ?? t('content.section.featured')}
      className={cn('relative overflow-hidden bg-sf-heading', boxed && 'rounded-sf-card')}
      data-hero-style={sale ? 'sale' : undefined}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setHovered(true)}
      onBlurCapture={() => setHovered(false)}
    >
      <div
        aria-live={playing ? 'off' : 'polite'}
        data-testid="hero-box"
        className={cn('relative w-full max-lg:grid', large ? 'lg:h-[40rem]' : 'lg:h-[28rem]')}
      >
        {banners.map((banner, i) => {
          const linkWhole = banner.link_url && !banner.button_label && !banner.secondary_button_label
          const content = (
            <>
              {/* `w-full`: with an auto width, Chrome can grow an aspect-ratio box sideways. */}
              <div data-testid="hero-picture" className="relative w-full max-md:aspect-(--sf-banner-ratio) md:max-lg:aspect-(--sf-banner-wide-ratio) lg:absolute lg:inset-0" style={heroBannerRatios(banner, 16 / 9)}>
                <BannerPicture banner={banner} sizes="100vw" priority={i === 0} className="absolute inset-0 max-lg:object-contain" />
              </div>
              <BannerScrim banner={banner} from={sale ? 'left' : banner.text_position} below="lg" />
              {bannerHasText(banner) && (
                <div data-testid="hero-text" className={cn('flex items-center lg:absolute lg:inset-0', sale ? JUSTIFY.left : JUSTIFY[banner.text_position])}>
                  <div className="mx-auto w-full max-w-sf px-6 py-6 lg:px-4 lg:py-0">
                    {sale ? <SaleBannerText banner={banner} /> : <BannerText banner={banner} size="hero" />}
                  </div>
                </div>
              )}
            </>
          )

          return (
            <div
              key={banner.id}
              role="group"
              aria-roledescription="slide"
              aria-label={banner.title ? t('content.section.slideTitled', { index: i + 1, count, title: banner.title }) : t('content.section.slide', { index: i + 1, count })}
              aria-hidden={i !== current}
              inert={i !== current}
              data-b-banner={banner.id}
              className={cn('transition-opacity duration-700 max-lg:[grid-area:1/1] motion-reduce:transition-none lg:absolute lg:inset-0', bannerFallbackClass(banner), i === current ? 'opacity-100' : 'pointer-events-none opacity-0')}
            >
              {linkWhole ? (
                <MenuLink url={banner.link_url!} aria-label={banner.title ?? banner.image.alt ?? t('content.section.openOffer')} className="block size-full">
                  {content}
                </MenuLink>
              ) : (
                content
              )}
            </div>
          )
        })}
      </div>

      {count > 1 && (
        // R1: on phones and tablets the controls sit in a strip under the picture, not over its (baked-in) text.
        <div className="flex items-center justify-center gap-3 py-3 lg:absolute lg:inset-x-0 lg:bottom-4 lg:py-0" data-testid="hero-controls">
          <button type="button" aria-label={t('content.section.previousSlide')} onClick={() => go(current - 1)} className="grid size-10 place-items-center rounded-full bg-white/90 text-sf-heading shadow hover:bg-white">
            <ChevronLeftIcon className="size-5" />
          </button>
          {/* 24px tap targets around 12px dots; a faint dark ring keeps white dots visible on light photos. */}
          <div className="flex gap-0.5">
            {banners.map((b, i) => (
              <button
                key={b.id}
                type="button"
                aria-label={t('content.section.goToSlide', { index: i + 1 })}
                aria-current={i === current ? 'true' : undefined}
                onClick={() => go(i)}
                className="group/dot grid size-6 place-items-center rounded-full"
              >
                <span
                  aria-hidden
                  className={cn('size-3 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.25)] transition-colors', i === current ? 'bg-white' : 'bg-white/30 group-hover/dot:bg-white/70')}
                />
              </button>
            ))}
          </div>
          <button type="button" aria-label={t('content.section.nextSlide')} onClick={() => go(current + 1)} className="grid size-10 place-items-center rounded-full bg-white/90 text-sf-heading shadow hover:bg-white">
            <ChevronRightIcon className="size-5" />
          </button>
          {config.autoplay_seconds > 0 && (
            <button
              type="button"
              aria-label={playing ? t('content.section.stopSlides') : t('content.section.startSlides')}
              onClick={() => setPlaying((p) => !p)}
              className="grid size-10 place-items-center rounded-full bg-white/90 text-sf-heading shadow hover:bg-white"
            >
              {playing ? <PauseIcon className="size-4" /> : <PlayIcon className="size-4" />}
            </button>
          )}
        </div>
      )}
    </section>
    </Boxed>
  )
}

/** `config.width` "boxed": as wide as the page's content, with the corners of a card. Otherwise the slides run from edge to edge. */
function Boxed({ on, children }: { on: boolean; children: ReactNode }) {
  return on ? <div className="mx-auto max-w-sf px-4 pt-4 lg:pt-6" data-hero-width="boxed">{children}</div> : children
}

/** At most three banners as tiles: side by side from `md`, stacked below. */
const MAX_TILES = 3

/**
 * Editorial tiles (handmade): the slider's first three banners side by side, each an image with
 * its kicker, heading and link below. The heading link covers the whole tile.
 */
function HeroTiles({ section }: Props) {
  const { t } = useLocale()
  const tiles = section.banners.slice(0, MAX_TILES)
  if (tiles.length === 0) return null

  return (
    <section aria-label={section.title ?? t('content.section.featured')} className="mx-auto max-w-sf px-4 py-8 lg:py-12" data-hero-style="tiles">
      <ul className={cn('grid gap-6 lg:gap-8', tiles.length === 2 && 'md:grid-cols-2', tiles.length === 3 && 'md:grid-cols-3')}>
        {tiles.map((banner, i) => (
          <li key={banner.id}>
            <HeroTile banner={banner} priority={i === 0} wide={tiles.length === 1} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function HeroTile({ banner, priority, wide }: { banner: StoreBanner; priority: boolean; wide: boolean }) {
  const { t } = useLocale()
  const url = banner.link_url ?? banner.secondary_link_url
  const label = banner.button_label ?? (url ? t('theme.hero.shopNow') : null)
  const cover = 'after:absolute after:inset-0 focus-visible:outline-none'

  return (
    <article className="group relative flex h-full flex-col rounded-sf-card has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-4 has-[a:focus-visible]:outline-sf-accent" data-testid="hero-tile" data-b-banner={banner.id}>
      {/* R1: on phones (one tile per row) the tile takes its picture's shape and shows it whole. */}
      <div className="overflow-hidden rounded-sf-card bg-sf-canvas" style={phoneBannerRatio(banner, wide ? 16 / 7 : 4 / 3)}>
        <BannerPicture
          banner={banner}
          sizes={wide ? '100vw' : '(min-width: 768px) 33vw, 100vw'}
          priority={priority}
          className={cn(
            'transition-transform duration-700 ease-out group-hover:scale-[1.03] motion-reduce:transition-none max-md:aspect-(--sf-banner-ratio) max-md:object-contain',
            wide ? 'md:aspect-[16/7]' : 'md:aspect-[4/5]',
          )}
        />
      </div>
      <div className="flex flex-col items-start gap-2 pt-5">
        {banner.kicker && <p className="text-xs font-medium tracking-[0.2em] text-sf-text uppercase">{banner.kicker}</p>}
        {banner.title ? (
          <h2 className="sf-heading-case text-2xl leading-tight font-semibold lg:text-3xl">
            {url ? (
              <MenuLink url={url} className={cn(cover, 'transition-colors hover:text-sf-accent')}>
                {banner.title}
              </MenuLink>
            ) : (
              banner.title
            )}
          </h2>
        ) : (
          url && (
            <MenuLink url={url} className={cover}>
              <span className="sr-only">{banner.image.alt ?? t('content.section.openOffer')}</span>
            </MenuLink>
          )
        )}
        {banner.subtitle && <p className="max-w-md text-sm leading-relaxed">{banner.subtitle}</p>}
        {label && (
          <span aria-hidden className="mt-1 inline-flex items-center gap-2 border-b border-current pb-0.5 text-sm font-semibold text-sf-heading transition-colors group-hover:text-sf-accent">
            {label}
            <span className="transition-transform group-hover:translate-x-1 motion-reduce:transition-none">→</span>
          </span>
        )}
      </div>
    </article>
  )
}
