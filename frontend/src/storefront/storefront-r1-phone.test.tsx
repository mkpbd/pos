import { render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockApi, ok } from '@/test/utils'
import { BootstrapContext } from './api'
import { compileStyles } from './builder/compile-styles'
import { PageRenderer } from './builder/page-renderer'
import { documentOf, elementNode, IMAGE_MEDIA_ID, payloadOf } from './builder/test-payload'
import { ProductGallery } from './catalog/product-gallery'
import { ProductImage } from './catalog/product-image'
import type { GalleryImage } from './catalog/option-photos'
import { PopupBanner } from './popup/popup-banner'
import { BannerGrid } from './sections/banner-grid'
import { HeroSlider } from './sections/hero-slider'
import { bootstrapFixture, popupFixture } from './test-fixtures'
import type { LayoutVariants, MediaRef, StoreBanner, StorefrontBootstrap, StoreSection } from './types'

/*
 * R1: pictures on phones. The banner box follows the shape of the picture phones get, the phone
 * picture is used wherever there is one, product pictures keep their box, and builder pictures with
 * a computer height don't keep it on phones.
 */

const media = (id: string, width: number, height: number): MediaRef => ({ id, url: `/m/${id}.jpg`, srcset: `/m/${id}.jpg ${width}w`, width, height, alt: null })
const desktop = media('wide', 1600, 600)
const phone = media('tall', 1080, 1350)

const banner = (id: string, overrides: Partial<StoreBanner> = {}): StoreBanner => ({
  id, kicker: null, title: null, subtitle: null, link_url: null, button_label: null, secondary_link_url: null, secondary_button_label: null,
  image: desktop, mobile_image: phone, text_color: '#ffffff', text_position: 'center', ...overrides,
})

const hero = (banners: StoreBanner[], height: 'medium' | 'large' = 'medium') =>
  ({ id: 's-hero', type: 'hero_slider', title: null, subtitle: null, config: { autoplay_seconds: 0, height }, banners }) as Extract<StoreSection, { type: 'hero_slider' }>

function withStore(tree: ReactNode, layout: Partial<LayoutVariants> = {}, overrides: Partial<StorefrontBootstrap> = {}) {
  const base = bootstrapFixture(overrides)
  const bootstrap = { ...base, theme: { ...base.theme, layout: { ...base.theme.layout, ...layout } } }
  return render(
    <BootstrapContext value={bootstrap}>
      <MemoryRouter>{tree}</MemoryRouter>
    </BootstrapContext>,
  )
}

const ratioOf = (el: HTMLElement) => el.style.getPropertyValue('--sf-banner-ratio')

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
})

describe('hero slider width', () => {
  it('runs from edge to edge unless the section asks for the page width', () => {
    const section = hero([banner('b-1')])
    const { unmount } = withStore(<HeroSlider section={section} />)
    expect(screen.getByTestId('hero-box').closest('[data-hero-width]')).toBeNull()
    unmount()

    withStore(<HeroSlider section={{ ...section, config: { ...section.config, width: 'boxed' } }} />)
    const box = screen.getByTestId('hero-box').closest('[data-hero-width="boxed"]')
    expect(box).toHaveClass('mx-auto', 'max-w-sf')
    expect(box?.querySelector('section')).toHaveClass('rounded-sf-card')
  })
})

describe('hero slider on tablets', () => {
  it('shows the computer picture whole, in its own shape: the box takes that shape between 768 and 1024 px', () => {
    withStore(<HeroSlider section={hero([banner('b-1')])} />)
    const picture = screen.getByTestId('hero-picture')
    expect(picture).toHaveClass('md:max-lg:aspect-(--sf-banner-wide-ratio)')
    expect(Number(picture.style.getPropertyValue('--sf-banner-wide-ratio'))).toBeGreaterThanOrEqual(1)
  })
})

describe('hero slider on phones', () => {
  it('a picture-only slide: the picture box takes the phone picture’s shape and shows it whole; computers keep the fixed height', () => {
    const { container } = withStore(<HeroSlider section={hero([banner('b-1')])} />)
    const box = screen.getByTestId('hero-box')
    expect(box).toHaveClass('max-lg:grid', 'lg:h-[28rem]')
    expect(box.className).not.toContain('min-h')
    const picture = screen.getByTestId('hero-picture')
    expect(picture).toHaveClass('max-md:aspect-(--sf-banner-ratio)', 'md:max-lg:aspect-(--sf-banner-wide-ratio)', 'lg:absolute', 'lg:inset-0')
    expect(ratioOf(picture)).toBe('0.8')
    expect(screen.queryByTestId('hero-text')).toBeNull()

    const source = container.querySelector('source')!
    expect(source).toHaveAttribute('media', '(max-width: 767px)')
    expect(source).toHaveAttribute('srcset', phone.srcset)
    expect(source).toHaveAttribute('width', '1080')
    expect(source).toHaveAttribute('height', '1350')
    expect(container.querySelector('img')).toHaveClass('object-cover', 'max-lg:object-contain')
  })

  it('without a phone picture the desktop picture’s shape is used, however wide', () => {
    withStore(<HeroSlider section={hero([banner('b-1', { mobile_image: null })])} />)
    expect(ratioOf(screen.getByTestId('hero-picture'))).toBe('2.6667')
    screen.getByTestId('hero-box').remove()

    withStore(<HeroSlider section={hero([banner('b-2', { mobile_image: media('strip', 4000, 800) })])} />)
    expect(ratioOf(screen.getByTestId('hero-picture'))).toBe('5')
  })

  it('a slide with text: the whole picture with the text below it on phones and tablets (no min height, no phone scrim), over it from 1024 px', () => {
    withStore(<HeroSlider section={hero([banner('b-1', { title: 'Eid sale', mobile_image: null })], 'large')} />)
    const box = screen.getByTestId('hero-box')
    expect(box).toHaveClass('lg:h-[40rem]')
    expect(box.className).not.toContain('min-h')
    expect(ratioOf(screen.getByTestId('hero-picture'))).toBe('2.6667')
    const text = screen.getByTestId('hero-text')
    expect(text).toHaveClass('lg:absolute', 'lg:inset-0')
    expect(text).not.toHaveClass('absolute')
    expect(within(text).getByRole('heading', { name: 'Eid sale' })).toBeInTheDocument()
    expect(screen.getByTestId('banner-scrim')).toHaveClass('hidden', 'lg:block')
    expect(screen.queryByTestId('banner-scrim-mobile')).toBeNull()
  })

  it('slides share one grid cell on phones and tablets (box as tall as the tallest), stacked absolutely from 1024 px', () => {
    withStore(<HeroSlider section={hero([banner('b-1'), banner('b-2', { title: 'Two', mobile_image: null })])} />)
    const slides = screen.getAllByRole('group', { hidden: true })
    for (const slide of slides) expect(slide).toHaveClass('max-lg:[grid-area:1/1]', 'lg:absolute', 'lg:inset-0')
    expect(slides.map((s) => ratioOf(s.querySelector('[data-testid="hero-picture"]')!))).toEqual(['0.8', '2.6667'])
  })

  it('the sale style uses the same layout; the controls sit under the slides on phones, over them on computers', () => {
    withStore(<HeroSlider section={hero([banner('b-1'), banner('b-2', { title: 'Two' })])} />, { hero_style: 'sale' })
    expect(screen.getByTestId('hero-box')).toHaveClass('max-lg:grid')
    expect(within(screen.getByTestId('hero-text')).getByTestId('sale-banner-text')).toBeInTheDocument()
    expect(screen.getByTestId('hero-controls')).toHaveClass('lg:absolute', 'lg:bottom-4')
    expect(screen.getByTestId('hero-controls')).not.toHaveClass('absolute')
  })

  it('tiles: each tile takes its picture’s shape on phones (whole picture), the editorial shape from 768 px', () => {
    const { container } = withStore(<HeroSlider section={hero([banner('b-1'), banner('b-2')])} />, { hero_style: 'tiles' })
    const tile = screen.getAllByTestId('hero-tile')[0]!
    const img = tile.querySelector('img')!
    expect(img).toHaveClass('max-md:aspect-(--sf-banner-ratio)', 'max-md:object-contain', 'md:aspect-[4/5]')
    expect(ratioOf(img.closest('div')!)).toBe('0.8')
    expect(container.querySelectorAll('source')).toHaveLength(2)
  })
})

describe('banner grid on phones', () => {
  const grid = (banners: StoreBanner[], layout: '2-col' | '3-col' | '3-col-split' = '3-col') =>
    ({ id: 's-grid', type: 'banner_grid', title: null, subtitle: null, config: { layout }, banners }) as Extract<StoreSection, { type: 'banner_grid' }>

  it('below 640 px every tile shows its whole picture in its own shape, text below it; 4:3 with text over it from 640 px', () => {
    const { container } = withStore(<BannerGrid section={grid([banner('b-1'), banner('b-2', { title: 'Shoes', mobile_image: null })])} />)
    const [first, second] = screen.getAllByRole('listitem')
    expect(first).toHaveClass('sm:aspect-[4/3]', 'sm:min-h-56')
    expect(first!.className).not.toMatch(/(^|\s)(aspect-\[4\/3\]|min-h-56)/)
    const firstPicture = within(first!).getByTestId('tile-picture')
    expect(firstPicture).toHaveClass('max-sm:aspect-(--sf-banner-ratio)', 'sm:absolute', 'sm:inset-0')
    expect(ratioOf(firstPicture)).toBe('0.8')
    expect(first!.querySelector('img')).toHaveClass('max-sm:object-contain')
    expect(first!.querySelector('source')).toHaveAttribute('srcset', phone.srcset)
    expect(within(first!).queryByTestId('tile-text')).toBeNull()
    // With text: no minimum height on phones, the picture keeps its shape, the text sits below it.
    expect(second!.className).not.toMatch(/(^|\s)min-h-56/)
    expect(ratioOf(within(second!).getByTestId('tile-picture'))).toBe('2.6667')
    const text = within(second!).getByTestId('tile-text')
    expect(text).toHaveClass('sm:absolute', 'sm:inset-0', 'sm:items-end')
    expect(text).not.toHaveClass('absolute')
    expect(within(second!).getByTestId('banner-scrim')).toHaveClass('max-sm:hidden')
    expect(container.querySelectorAll('source')).toHaveLength(1)
  })

  it('the split layout gets the phone shape too', () => {
    withStore(<BannerGrid section={grid([banner('b-1'), banner('b-2'), banner('b-3'), banner('b-4')], '3-col-split')} />)
    for (const tile of screen.getAllByRole('listitem')) expect(within(tile).getByTestId('tile-picture')).toHaveClass('max-sm:aspect-(--sf-banner-ratio)')
  })

  it('a tile linked as a whole keeps the link in the flow on phones and over the tile from 640 px', () => {
    withStore(<BannerGrid section={grid([banner('b-1', { title: 'Shoes', link_url: '/shoes' })])} />)
    const link = screen.getByRole('link', { name: 'Shoes' })
    expect(link).toHaveClass('block', 'sm:absolute', 'sm:inset-0')
    expect(link).not.toHaveClass('absolute')
  })
})

describe('popup banner on phones', () => {
  it('uses the phone picture (with its size) and never crops the picture', async () => {
    withStore(<PopupBanner />, {}, { popup: popupFixture({ mobile_image: phone }) })
    const dialog = await screen.findByTestId('popup-banner')
    const source = dialog.querySelector('source')!
    expect(source).toHaveAttribute('srcset', phone.srcset)
    expect(source).toHaveAttribute('width', '1080')
    expect(source).toHaveAttribute('height', '1350')
    expect(dialog.querySelector('img')).toHaveClass('object-contain', 'max-h-[50dvh]')
    expect(dialog.querySelector('img')).not.toHaveClass('object-cover')
  })
})

describe('product pictures', () => {
  it('cards: a square box, the whole picture on a neutral background unless the card style asks to fill', () => {
    const { container, rerender } = render(<ProductImage image={{ url: '/p.jpg', alt: null }} alt="Shirt" />)
    expect(container.firstElementChild).toHaveClass('aspect-square', 'bg-sf-surface', 'overflow-hidden')
    expect(container.querySelector('img')).toHaveClass('size-full', 'object-contain')
    rerender(<ProductImage image={{ url: '/p.jpg', alt: null }} alt="Shirt" fit="cover" />)
    expect(container.querySelector('img')).toHaveClass('object-cover')
  })

  it('product page: thumbnails scroll sideways in one row on phones, the grid from 768 px', () => {
    const images = Array.from({ length: 8 }, (_, i) => ({ id: `i${i}`, url: `/p${i}.jpg`, alt: null }) as unknown as GalleryImage)
    render(<ProductGallery images={images} name="Shirt" index={0} onIndexChange={() => {}} zoom={false} />)
    const list = screen.getByTestId('gallery-thumbnails')
    expect(list).toHaveClass('grid', 'grid-cols-5', 'max-md:flex', 'max-md:overflow-x-auto')
    for (const item of within(list).getAllByRole('listitem')) expect(item).toHaveClass('max-md:shrink-0', 'max-md:w-[calc((100%-2rem)/5)]')
  })
})

describe('builder pictures on phones', () => {
  const doc = (type: string, style: unknown) => [
    { id: 's_one', type: 'section', style: {}, visibility: { desktop: true, tablet: true, mobile: true }, columns: [{ id: 'c_one', type: 'column', width: { base: 100 }, style: {}, elements: [{ id: 'e_one', type, style }] }] },
  ]
  const phoneBlock = (css: string) => css.slice(css.indexOf('@media (max-width: 639px)'))

  it('a computer height on a picture element gives way to its shape on phones; a phone height wins', () => {
    const css = compileStyles(doc('image', { base: { size: { height: '480px' } } }))
    expect(css).toContain('[data-b="e_one"]{height:480px}')
    expect(phoneBlock(css)).toContain('[data-b="e_one"]{height:auto}')
    expect(compileStyles(doc('gallery', { tablet: { size: { height: '30rem' } } }))).toContain('[data-b="e_one"]{height:auto}')
    expect(compileStyles(doc('image', { base: { size: { height: '480px' } }, mobile: { size: { height: '200px' } } }))).not.toContain('height:auto')
    // Not pictures, and pictures without a height: unchanged.
    expect(compileStyles(doc('heading', { base: { size: { height: '480px' } } }))).not.toContain('height:auto')
    expect(compileStyles(doc('image', {}))).not.toContain('height:auto')
  })

  function renderImage(style: unknown) {
    mockApi({ 'GET /store/bootstrap': ok(bootstrapFixture()) })
    const page = payloadOf(documentOf([elementNode('image', 'e_pic', { media_id: IMAGE_MEDIA_ID, aspect: null }, { style } as never)]))
    return render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <PageRenderer page={page} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
  }

  it('an image without a height keeps its own shape (h-auto)', () => {
    const { container } = renderImage({})
    const img = container.querySelector('[data-b="e_pic"] img')!
    expect(img).toHaveClass('h-auto', 'w-full')
    expect(img).not.toHaveClass('h-full')
  })

  it('an image with a computer height fills that box (its fit) and follows its shape on phones', () => {
    const { container } = renderImage({ base: { size: { height: '400px' } } })
    expect(container.querySelector('[data-b="e_pic"] img')).toHaveClass('h-full', 'object-cover')
    const css = [...container.querySelectorAll('style')].map((s) => s.textContent).join('\n')
    expect(css).toContain('height:400px')
    expect(phoneBlock(css)).toMatch(/\[data-b="e_pic"\]\{height:auto\}/)
  })
})
