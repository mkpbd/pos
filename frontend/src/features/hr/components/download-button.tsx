import { useState } from 'react'
import { DownloadIcon, Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/i18n/api-errors'
import { downloadFile } from '@/lib/api/download'

/** HR2: fetches a server file (payslip / salary sheet PDF, bank or bKash advice CSV) with the session; failures as a toast in the user's language. */
export function DownloadButton({ path, filename, label, iconOnly = false, size = 'default' }: { path: string; filename: string; label: string; iconOnly?: boolean; size?: 'default' | 'sm' }) {
  const [busy, setBusy] = useState(false)
  const open = async () => {
    setBusy(true)
    try {
      await downloadFile(path, { fallbackFilename: filename })
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }
  const icon = busy ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <DownloadIcon data-icon="inline-start" />
  return iconOnly ? (
    <Button variant="ghost" size="icon-sm" aria-label={label} title={label} disabled={busy} data-download={path} onClick={() => void open()}>{icon}</Button>
  ) : (
    <Button variant="outline" size={size} disabled={busy} data-download={path} onClick={() => void open()}>{icon} {label}</Button>
  )
}
