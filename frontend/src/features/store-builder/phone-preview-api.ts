import { api } from '@/lib/api/client'

/*
 * B22c "Preview on your phone": POST …/preview-link makes a share link to the document's draft
 * (24 hours, no sign-in; the server keeps at most five per document); DELETE …/preview-links stops them all.
 */

export type PreviewLink = { url: string; expires_at: string }

const base = (documentId: string) => `/storefront/builder/documents/${encodeURIComponent(documentId)}`

export async function createPreviewLink(documentId: string): Promise<PreviewLink> {
  return (await api.post<PreviewLink>(`${base(documentId)}/preview-link`)).data
}

export async function revokePreviewLinks(documentId: string): Promise<void> {
  await api.delete(`${base(documentId)}/preview-links`)
}
