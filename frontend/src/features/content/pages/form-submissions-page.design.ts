import { header, inPlace, list, needed, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /content/forms/:submissionId? */
export const formSubmissionsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
  }),
  tabs: tabs(),
  table: list({
    heading: inPlace('appDesigns.field.title'),
    note: inPlace('appDesigns.field.description'),
    status_tabs: inPlace('content.forms.statusTabs', { words: false }),
    search: inPlace('appDesigns.field.search'),
    from: inPlace('content.forms.receivedFrom'),
    to: inPlace('content.forms.to'),
    clear: inPlace('content.forms.clearFilters'),
    received: 'content.forms.receivedCol',
    form: 'content.forms.form',
    answers: needed('content.forms.answers'),
    status: 'content.status',
  }, { gap: 0 }),
}
