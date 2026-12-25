import type { WindowDesigns } from '@/components/common/page-window-designs'
import { WindowFrame, WindowReady } from './window-frame'

/** U5b: the designs of windows in the admin (main.tsx): each window is drawn by its published design, if it has one. */
export const adminWindows: WindowDesigns = {
  draw: (id, content) => <WindowFrame id={id}>{content}</WindowFrame>,
  open: () => false,
  ready: (id) => <WindowReady id={id} />,
}
