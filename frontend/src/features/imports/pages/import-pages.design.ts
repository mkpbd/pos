import { card, columns, fields, filters, header, inPlace, list, needed, pagination, part, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/** /imports */
export const importsParts: PageParts = {
  header: header({
    create: 'imports.new',
  }),
  filters: filters({
    type: wordless('imports.filter.type'),
    status: wordless('imports.filter.status'),
  }),
  table: list({
    file: needed('imports.col.file'),
    status: 'imports.col.status',
    rows: 'imports.col.rows',
    result: 'imports.col.result',
    by: 'imports.col.by',
  }),
  pagination,
}

/** /imports/new */
export const newImportParts: PageParts = {
  header: header({
    past: 'imports.wizard.past',
  }),
  type: card('imports.wizard.step1', fields({
    // As the server lists them; a user sees those they may import, which can be only one.
    products: needed('imports.type.products'),
    price_update: needed('imports.type.price_update'),
    suppliers: needed('imports.type.suppliers'),
    customers: needed('imports.type.customers'),
    opening_stock: needed('imports.type.opening_stock'),
  }), { required: true }),
  // This and the next once a type is chosen. A file with another first row is refused: "Download the template …".
  template: card('imports.wizard.step2', {
    intro: inPlace('appDesigns.field.intro', { words: false }),
    excel: needed('imports.wizard.excelTemplate'),
    csv: 'imports.wizard.csvTemplate',
    ...columns({
      column: needed('imports.columns.column'),
      required: 'imports.columns.required',
      example: 'imports.columns.example',
      help: 'imports.columns.help',
    }),
  }, { required: true }),
  upload: card('imports.wizard.step3', {
    file: needed('imports.wizard.file'),
    update_existing: { label: 'imports.wizard.updateExisting', help: true },
    submit: needed('imports.wizard.upload', { fixed: true }),
  }, { required: true }),
}
export const newImportLayout: PageLayout = { width: '56rem' }

/** /imports/:importId */
export const importParts: PageParts = {
  header: header({
    back: inPlace('imports.one.back', { words: false }),
    file: inPlace('imports.col.file', { words: false }),
    status: inPlace('imports.col.status', { required: true, words: false }),
  }),
  // One card at a time: being checked, ready to import, importing, finished, failed or cancelled.
  status: part('appDesigns.imports.state', {
    checking: inPlace('imports.one.checking'),
    intro: inPlace('appDesigns.field.intro', { words: false }),
    ready: inPlace('imports.one.ready'),
    new: inPlace('imports.one.new'),
    updated: inPlace('imports.one.updated'),
    skipped: inPlace('imports.one.skipped'),
    with_errors: inPlace('imports.one.withErrors'),
    // This and `failed_rows` say "below": wrong once a design puts the rows with errors elsewhere.
    no_valid_rows: inPlace('appDesigns.imports.noValidRows', { required: true }),
    some_errors: inPlace('appDesigns.imports.someErrors'),
    run: needed('imports.one.confirm', { words: false }),
    upload_corrected: 'imports.one.uploadCorrected',
    cancel: needed('imports.one.cancel'),
    importing: inPlace('imports.one.importing'),
    finished: inPlace('imports.one.finished'),
    created: inPlace('imports.one.created'),
    failed: inPlace('imports.one.failed'),
    failed_rows: inPlace('appDesigns.imports.failedRows'),
    done: inPlace('appDesigns.imports.done', { words: false }),
    another: inPlace('imports.one.another'),
    retry: inPlace('imports.one.retry'),
    start_again: inPlace('imports.one.startAgain'),
  }, { required: true }),
  errors: card('imports.errors.title', {
    intro: inPlace('appDesigns.field.intro', { words: false }),
    // The page lists the first 200.
    download: inPlace('imports.errors.download', { required: true }),
    ...columns({
      row: needed('imports.errors.row'),
      column: 'imports.errors.column',
      problem: needed('imports.errors.problem'),
    }),
  }, { required: true }),
}
export const importLayout: PageLayout = { width: '56rem' }
