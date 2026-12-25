/** The Customers page was the first with a design and had an id of its own. */
const KEPT: Readonly<Record<string, string>> = { customers: 'customers.list' }

/**
 * U2: the id of an admin page from its route: `/web-orders/:orderId/edit` → `web-orders.order.edit`.
 * Designs are stored under it (`app:<id>`), so a route that gets another address needs its earlier
 * id kept.
 */
export function frameId(route: string): string {
  const id = route
    .split('/')
    .filter(Boolean)
    .map((segment) => (segment.startsWith(':') ? segment.slice(1).replace(/\?$/, '').replace(/(Id|Key)$/, '').toLowerCase() : segment))
    .join('.')
  return KEPT[id] ?? id
}
