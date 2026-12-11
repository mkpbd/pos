import { render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { mockApi, ok } from '@/test/utils'
import { mediaIds } from '@/features/store-builder/render-tree'
import { PageRenderer } from './builder/page-renderer'
import { documentOf, elementNode, IMAGE_MEDIA_ID, payloadOf, sampleMedia } from './builder/test-payload'
import type { BuilderMedia } from './builder/types'
import { bootstrapFixture } from './test-fixtures'

/*
 * RP: the builder image element's optional phone picture — a <source> for phones (below 640 px)
 * with its own size, only when one is set and known to the payload.
 */

const PHONE_ID = '01a1c9d9-0000-7000-8000-0000000000ab'
const phone: BuilderMedia = { url: '/m/tall.jpg', srcset: '/m/tall-640.webp 640w, /m/tall.jpg 1080w', width: 1080, height: 1350, alt: null, focal: { x: 50, y: 20 } }

function renderImage(props: Record<string, unknown>, media: Record<string, BuilderMedia> = { ...sampleMedia, [PHONE_ID]: phone }) {
  mockApi({ 'GET /store/bootstrap': ok(bootstrapFixture()) })
  const page = payloadOf(documentOf([elementNode('image', 'e_pic', { media_id: IMAGE_MEDIA_ID, ...props })]), { media })
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <PageRenderer page={page} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('image element: phone picture', () => {
  it('a phone picture becomes a phone <source> with its own size; the main picture stays the <img>', () => {
    const { container } = renderImage({ mobile_media_id: PHONE_ID })
    const picture = container.querySelector('[data-b="e_pic"] picture')!
    const source = picture.querySelector('source')!
    expect(source).toHaveAttribute('media', '(max-width: 639px)')
    expect(source).toHaveAttribute('srcset', phone.srcset)
    expect(source).toHaveAttribute('sizes', '100vw')
    expect(source).toHaveAttribute('width', '1080')
    expect(source).toHaveAttribute('height', '1350')
    const img = picture.querySelector('img')!
    expect(img).toHaveAttribute('src', sampleMedia[IMAGE_MEDIA_ID]!.url)
    expect(img).toHaveAttribute('width', '1600')
    // No aspect and no height: the picture keeps its own shape on every device.
    expect(img).toHaveClass('h-auto', 'w-full')
    // Each picture's own focal point (the phone one applies below 640 px).
    expect(img).toHaveClass('max-sm:object-(--sf-focal-m,var(--sf-focal,50%_50%))')
    expect(img.style.getPropertyValue('--sf-focal-m')).toBe('50% 20%')
    expect(img.style.objectPosition).toBe('')
  })

  it('without a phone picture (or one the payload does not know, or the same picture) there is no <source>', () => {
    for (const [props, media] of [
      [{}, undefined],
      [{ mobile_media_id: null }, undefined],
      [{ mobile_media_id: PHONE_ID }, sampleMedia],
      [{ mobile_media_id: IMAGE_MEDIA_ID }, undefined],
    ] as const) {
      const { container, unmount } = renderImage(props, media)
      expect(container.querySelector('[data-b="e_pic"] img')).toBeInTheDocument()
      expect(container.querySelector('[data-b="e_pic"] picture')).toBeNull()
      expect(container.querySelector('source')).toBeNull()
      unmount()
    }
  })

  it('a boxed picture (an aspect) fills its box through the <picture>', () => {
    const { container } = renderImage({ mobile_media_id: PHONE_ID, aspect: '16:9', fit: 'contain' })
    expect(container.querySelector('[data-b="e_pic"] picture')).toHaveClass('block', 'h-full')
    expect(container.querySelector('[data-b="e_pic"] img')).toHaveClass('h-full', 'object-contain')
  })

  it('the editor canvas asks for the phone picture too', () => {
    const doc = documentOf([elementNode('image', 'e_pic', { media_id: IMAGE_MEDIA_ID, mobile_media_id: PHONE_ID })])
    expect(mediaIds(doc)).toEqual([IMAGE_MEDIA_ID, PHONE_ID])
  })
})
