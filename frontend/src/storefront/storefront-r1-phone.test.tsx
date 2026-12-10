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

describe('hero slider on phones', () => {
  it('a picture-only slide: the box takes the phone picture’s shape and shows it whole; computers keep the fixed height', () => {
    const { container } = withStore(<HeroSlider section={hero([banner('b-1')])} />)
    const box = screen.getByTestId('hero-box')
    expect(box).toHaveClass('max-md:aspect-(--sf-banner-ratio)', 'md:h-[28rem]')
    expect(box.className).not.toMatch(/(^|\s)h-\[20rem\]/)
    expect(box.className).not.toContain('min-h')
    expect(ratioOf(box)).toBe('0.8')

    const source = container.querySelector('source')!
    expect(source).toHaveAttribute('media', '(max-width: 767px)')
    expect(source).toHaveAttribute('srcset', phone.srcset)
    expect(source).toHaveAttribute('width', '1080')
    expect(source).toHaveAttribute('height', '1350')
    expect(container.querySelector('img')).toHaveClass('object-cover', 'max-md:object-contain')
  })

  it('without a phone picture the desktop picture’s shape is used, clamped to 3:1 at most', () => {
    withStore(<HeroSlider section={hero([banner('b-1', { mobile_image: null })])} />)
    expect(ratioOf(screen.getByTestId('hero-box'))).toBe('2.6667')
    screen.getByTestId('hero-box').remove()

    withStore(<HeroSlider section={hero([banner('b-2', { mobile_image: media('strip', 4000, 800) })])} />)
    expect(ratioOf(screen.getByTestId('hero-box'))).toBe('3')
  })

  it('a slide with overlay text keeps today’s phone height as a minimum and fills the box', () => {
    const { container } = withStore(<HeroSlider section={hero([banner('b-1', { title: 'Eid sale' })], 'large')} />)
    const box = screen.getByTestId('hero-box')
    expect(box).toHaveClass('max-md:min-h-[26rem]', 'md:h-[40rem]')
    expect(container.querySelector('img')).not.toHaveClass('max-md:object-contain')
  })

  it('the sale style uses the same box; the controls sit under the picture on phones, over it on computers', () => {
    withStore(<HeroSlider section={hero([banner('b-1'), banner('b-2', { title: 'Two' })])} />, { hero_style: 'sale' })
    expect(screen.getByTestId('hero-box')).toHaveClass('max-md:aspect-(--sf-banner-ratio)', 'max-md:min-h-[20rem]')
    expect(screen.getByTestId('hero-controls')).toHaveClass('md:absolute', 'md:bottom-4')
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

  it('a tile follows its phone picture below 640 px; 4:3 from 640 px; the phone picture is used', () => {
    const { container } = withStore(<BannerGrid section={grid([banner('b-1'), banner('b-2', { title: 'Shoes', mobile_image: null })])} />)
    const [first, second] = screen.getAllByRole('listitem')
    expect(first).toHaveClass('max-sm:aspect-(--sf-banner-ratio)', 'sm:aspect-[4/3]', 'sm:min-h-56')
    expect(first!.className).not.toMatch(/(^|\s)aspect-\[4\/3\]/)
    expect(ratioOf(first!)).toBe('0.8')
    expect(first!.querySelector('img')).toHaveClass('max-sm:object-contain')
    expect(first!.querySelector('source')).toHaveAttribute('srcset', phone.srcset)
    // With overlay text: the minimum height stays and the picture fills the tile.
    expect(second).toHaveClass('min-h-56')
    expect(ratioOf(second!)).toBe('2.6667')
    expect(second!.querySelector('img')).not.toHaveClass('max-sm:object-contain')
    expect(container.querySelectorAll('source')).toHaveLength(1)
  })

  it('the split layout gets the phone shape too', () => {
    withStore(<BannerGrid section={grid([banner('b-1'), banner('b-2'), banner('b-3'), banner('b-4')], '3-col-split')} />)
    for (const tile of screen.getAllByRole('listitem')) expect(tile).toHaveClass('max-sm:aspect-(--sf-banner-ratio)')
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
