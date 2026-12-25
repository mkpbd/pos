import { card, columns, fields, header, inPlace, needed, part, values, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'
import { onlineListing } from '@/features/online-catalog/pages/product-listing-page.design'

/** The product's own fields, on both pages. */
const details = card('products.editor.details', fields({
  name: needed('products.form.name', { help: undefined }),
  description: 'products.form.description',
  type: 'products.form.type',
  unit_id: needed('products.form.unit'),
  category_id: 'products.form.category',
  brand_id: 'products.form.brand',
}), { required: true })
const selling = card('products.editor.selling', fields({
  tax_rate_id: 'products.form.tax',
  max_discount_percent: 'products.form.maxDiscount',
  is_active: 'products.form.active',
  open_price: 'products.form.openPrice',
}))
const tracking = card('products.tracking.title', fields({
  track_stock: 'products.tracking.stock',
  track_batches: 'products.tracking.batches',
  track_serials: 'products.tracking.serials',
}))
/** Screen readers know the card by it. */
const regionName = needed('appDesigns.field.heading', { fixed: true })
const images = card('products.images.title', { add: needed('products.images.add', { fixed: true }) })

/** /products/new */
export const newProductParts: PageParts = {
  header: header({
    back: wordless('products.editor.back', { fixed: true }),
    create_another: 'products.editor.createAnother',
    save: needed('products.editor.create'),
  }),
  notes: part('appDesigns.part.note', {
    copied: wordless('appDesigns.products.copyNote', { fixed: true }),
    required_note: inPlace('common.requiredNote'),
  }),
  details,
  selling,
  options: card('products.newOptions.title', {
    shortcuts: wordless('appDesigns.products.optionShortcuts'),
    add_option: needed('products.grid.addOption'),
  }),
  price: card('products.price.title', {
    ...fields({
      purchase_price: needed('products.grid.col.purchase_price'),
      profit_percent: 'products.price.percent',
      selling_price: needed('products.grid.col.selling_price'),
      compare_at_price: 'products.grid.col.compare_at_price',
      wholesale_price: 'products.grid.col.wholesale_price',
      profit: wordless('appDesigns.products.profit', { help: undefined }),
      sku: { label: 'products.grid.col.sku', help: undefined },
      barcodes: { label: 'products.grid.col.barcodes', help: undefined },
      reorder_level: 'products.grid.col.reorder_level',
      weight_grams: 'products.grid.col.weight_grams',
    }),
    generate_barcode: inPlace('products.form.generateBarcode', { help: true }),
  }, { required: true }),
  tracking,
  opening_stock: card('products.opening.title', fields({
    opening_stock: { label: 'products.opening.quantity', help: undefined },
    stock_store_id: needed('products.opening.store'),
  })),
  images,
  specifications: card('onlineCatalog.listing.specifications', { add: needed('onlineCatalog.listing.addSpecification', { fixed: true }) }),
}
export const newProductLayout: PageLayout = { width: '80rem' }

/** /products/:productId */
export const productParts: PageParts = {
  header: header({
    back: wordless('products.editor.back', { fixed: true }),
    status: needed('catalog.status', { words: false, fixed: true }),
    print_labels: 'products.printLabels',
    more: wordless('products.editor.more'),
    save: needed('products.editor.saveDetails'),
    unsaved: inPlace('products.editor.unsaved'),
    sections: wordless('products.editor.sections', { fixed: true }),
  }),
  summary: part('products.summary.label', values({
    price: 'products.summary.price',
    stock: 'products.summary.stock',
    sku: 'products.summary.sku',
    variants: 'products.summary.variants',
  })),
  notes: part('appDesigns.part.note', { required_note: 'common.requiredNote' }),
  details,
  selling,
  tracking,
  variants: card('products.grid.title', {
    heading: regionName,
    options: inPlace('products.grid.options'),
    add_option: needed('products.grid.addOption', { fixed: true }),
    adjust_stock: inPlace('products.grid.adjustStock'),
    stock_store_id: needed('products.grid.openingStockTo', { fixed: true, help: true }),
    save_quantities: needed('products.grid.saveQty', { fixed: true }),
    undo: 'products.grid.undo',
    save: needed('products.grid.save'),
  }, { required: true }),
  images,
  option_photos: card('products.photos.title', {
    heading: regionName,
    photo_option: needed('products.photos.option', { fixed: true }),
    hint: inPlace('appDesigns.products.photosHint'),
    save: needed('products.photos.save', { fixed: true }),
  }),
  back_in_stock: card('products.backInStock.title', {
    heading: regionName,
    ...columns({
      email: needed('products.backInStock.email'),
      variant: 'products.backInStock.variant',
      asked_on: 'products.backInStock.askedOn',
      status: 'products.backInStock.statusColumn',
    }),
  }),
  supply: card('supplyChain.section.title', {
    variant: needed('supplyChain.section.variant', { fixed: true }),
    suppliers: inPlace('appDesigns.supplyChain.suppliers'),
    price_history: wordless('supplyChain.price.button'),
    add_supplier: 'supplyChain.variant.addSupplier',
    ...columns({
      supplier: needed('supplyChain.col.supplier'),
      unit_cost: 'supplyChain.col.unitCost',
      pack: 'supplyChain.col.pack',
      min_order: 'supplyChain.col.minOrder',
      lead_time: 'supplyChain.col.leadTime',
      last_cost: 'supplyChain.col.lastCost',
      change_90: 'supplyChain.col.change90',
      actions: needed('supplyChain.col.actions', { words: false }),
    }),
    rules: inPlace('supplyChain.rules.title', { help: true }),
  }),
  locations: card('inventory.variantLocations.title', {
    ...values({ variant: needed('inventory.variantLocations.variant'), store: needed('inventory.col.store') }),
    // Saving without one makes the first of the others the primary one.
    primary: needed('inventory.variantLocations.primaryLocation', { fixed: true }),
    overflow: inPlace('inventory.variantLocations.overflowLocations'),
    save: needed('inventory.variantLocations.save', { fixed: true }),
  }),
  kit: part('products.kit.title', {
    heading: inPlace('appDesigns.field.heading'),
    intro: wordless('appDesigns.field.intro', { fixed: true }),
    variant: needed('products.kit.variant', { fixed: true }),
    ...columns({
      product: needed('products.kit.product'),
      sku: 'products.kit.sku',
      quantity: needed('products.kit.quantity'),
      avg_cost: 'products.kit.avgCost',
      remove: needed('products.kit.remove', { words: false }),
    }),
    estimate: inPlace('products.kit.estimate'),
    save: needed('products.kit.save', { fixed: true }),
  }),
  online: onlineListing,
}
export const productLayout: PageLayout = { width: '80rem' }
