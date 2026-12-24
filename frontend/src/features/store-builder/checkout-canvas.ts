import { useMemo } from 'react'
import { useStorefrontSettingsQuery } from '@/features/storefront/api'
import type { StoreTemplateKey } from '@/storefront/builder/templates/types'
import type { StorefrontBootstrap } from '@/storefront/types'

/**
 * CF3: the checkout design's canvas draws the fields as the store set them. They are store
 * settings (Settings → Checkout, or the checkout section's "Checkout fields"), not part of the
 * design, so the editor puts them in the bootstrap it sends the canvas; a save there updates the
 * settings cache and so the preview at once. Other designs get the bootstrap as it is.
 */
export function useCanvasBootstrap(bootstrap: StorefrontBootstrap, template: StoreTemplateKey | null): StorefrontBootstrap {
  const checkout = template === 'checkout'
  const settings = useStorefrontSettingsQuery(checkout).data
  return useMemo(() => {
    if (!checkout || !settings) return bootstrap
    const current = bootstrap.checkout
    return {
      ...bootstrap,
      checkout: {
        email: settings.checkout_email ?? current?.email ?? 'optional',
        phone_verification: settings.checkout_phone_verification ?? current?.phone_verification ?? 'off',
        division: settings.checkout_division ?? current?.division,
        postcode: settings.checkout_postcode ?? current?.postcode,
        area: settings.checkout_area ?? current?.area,
        notes: settings.checkout_notes ?? 'optional',
        field_labels: settings.checkout_field_labels ?? {},
        // Saved fields always have their key (only a field being added has none).
        custom_fields: (settings.checkout_custom_fields ?? []).flatMap((field) => (field.key ? [{ ...field, key: field.key, label_bn: field.label_bn ?? null }] : [])),
      },
    }
  }, [bootstrap, checkout, settings])
}
