/** B23b: the inspector groups' open state, remembered per group id for the session (module memory). */
export const rememberedGroups = new Map<string, boolean>()

/** Tests: forget every group's remembered open state. */
export function forgetInspectorGroups(): void {
  rememberedGroups.clear()
}

/** Whether any of `keys` (or a key under one of them: `items.0.title`) has a problem. */
export function hasErrorIn(errors: Record<string, string>, keys: readonly string[]): boolean {
  return Object.keys(errors).some((key) => keys.some((k) => key === k || key.startsWith(`${k}.`)))
}
