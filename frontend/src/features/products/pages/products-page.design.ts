import { filters, header, list, needed, pagination, part, wordless, type PageParts } from '@/features/app-designs/parts'

/** /products */
export const productsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    print_labels: 'products.printLabels',
    import: 'appDesigns.field.import',
    create: 'products.new',
  }),
  filters: filters({
    search: 'appDesigns.field.search',
    category: wordless('products.col.category'),
    brand: wordless('products.filter.brand'),
    status: wordless('products.filter.status'),
    stock: wordless('products.filter.stock'),
    sort: wordless('products.sort'),
    clear: 'products.filter.clear',
  }),
  alerts: part('products.alerts.label', {
    low: wordless('products.stock.low'),
    out: wordless('products.stock.out'),
  }),
  table: list({
    select: wordless('appDesigns.field.select'),
    image: wordless('products.col.image'),
    product: needed('products.col.product'),
    category: 'products.col.category',
    price: 'products.col.price',
    stock: 'products.col.stock',
    variants: 'products.col.variants',
    status: 'products.col.status',
    actions: needed('products.col.actions', { words: false }),
  }),
  pagination,
}
