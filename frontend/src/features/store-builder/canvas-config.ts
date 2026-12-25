import type { View } from './inspector/style-model'

/** The canvas page (builder-canvas.html; the dev middleware and production Nginx serve it here). */
export const CANVAS_URL = '/admin/builder-canvas'

export const DEVICE_WIDTHS: Record<View, number> = { desktop: 1366, laptop: 1152, tablet: 768, mobile: 375 }
