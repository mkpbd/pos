import { useEffect } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/use-i18n'
import { nodeName } from './commands'
import { setLocked } from './item-marks'
import type { EditorStore } from './store'
import type { ElementsMetadata } from './api'
import { findNode } from './tree'

/** U3: an edit a lock stopped: which item is locked, with Unlock right there (one message at a time). */
export function useLockNotes(store: EditorStore, registry?: ElementsMetadata) {
  useEffect(
    () =>
      store.subscribe((state, previous) => {
        if (!state.lockedEdit || state.lockedEdit === previous.lockedEdit) return
        const { id } = state.lockedEdit
        const node = findNode(state.content, id)?.node
        if (!node) return
        toast.info(translate('builderEditor.lock.refused', { name: nodeName(node, registry) }), {
          id: 'locked-item',
          action: { label: translate('builderEditor.lock.unlock'), onClick: () => store.getState().apply((c) => setLocked(c, [id], false)) },
        })
      }),
    [store, registry],
  )
}
