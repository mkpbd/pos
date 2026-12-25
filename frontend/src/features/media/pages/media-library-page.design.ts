import { header, inPlace, part, type PageParts } from '@/features/app-designs/parts'

/** /media */
export const mediaParts: PageParts = {
  header: header(),
  // The folders stand beside the pictures, so both are one part.
  table: part('appDesigns.part.list', {
    upload: inPlace('media.upload.input', { words: false }),
    search: inPlace('appDesigns.field.search'),
  }, { required: true, gap: 0 }),
}
