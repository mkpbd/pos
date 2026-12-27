import { useCallback, type ComponentProps } from 'react'

/** A picture chosen on this device, before (or while) it is sent. */
export function LocalPicture({ file, ...props }: { file: File } & Omit<ComponentProps<'img'>, 'src' | 'ref'>) {
  const show = useCallback(
    (image: HTMLImageElement | null) => {
      if (!image) return
      const address = URL.createObjectURL(file)
      image.src = address
      return () => URL.revokeObjectURL(address)
    },
    [file],
  )
  return <img ref={show} {...props} />
}
