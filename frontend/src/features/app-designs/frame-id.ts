/**
 * U2: the id of an admin page whose frame alone can be designed, from its route:
 * `/web-orders/:orderId/edit` → `web-orders.order.edit`. Designs are stored under it
 * (`app:<id>`), so a route that gets another address needs its earlier id kept.
 */
export function frameId(route: string): string {
  return route
    .split('/')
    .filter(Boolean)
    .map((segment) => (segment.startsWith(':') ? segment.slice(1).replace(/\?$/, '').replace(/(Id|Key)$/, '').toLowerCase() : segment))
    .join('.')
}
