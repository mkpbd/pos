/** Pictures the browser can read here; choosing one on an iPhone turns HEIC into JPEG. */
export const PICTURE_TYPES = 'image/jpeg,image/png,image/webp'

/** Written anew until it is small enough; the last try is taken as it is. */
const QUALITIES = [0.85, 0.7, 0.5]

/**
 * A photo as a JPEG small enough to send (LC1b): turned upright, at most `maxSide` pixels long and
 * without the camera's data. Null when the browser cannot read the file.
 */
export async function shrinkPicture(file: File, maxSide = 1600, maxBytes = 1_800_000): Promise<File | null> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return null
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')
  if (!context) return null
  // JPEG has no transparency: white behind it, not black.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  let blob: Blob | null = null
  for (const quality of QUALITIES) {
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (blob && blob.size <= maxBytes) break
  }
  return blob && new File([blob], 'picture.jpg', { type: 'image/jpeg' })
}
