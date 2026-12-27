import { card, columns, fields, header, inPlace, needed, part, tabs, values, wordless, type PageParts } from '@/features/app-designs/parts'

/** /storefront/assistant: the assistant's settings, then what shoppers asked it in the chosen days. */
export const assistantParts: PageParts = {
  header: header(),
  tabs: tabs(),
  intro: part('appDesigns.assistant.intro', {
    title: inPlace('appDesigns.field.title'),
    text: inPlace('appDesigns.field.description'),
  }),
  // Nowhere else can the assistant be set. It also says that AI is off, and that the settings load or could not.
  settings: card('storeAssistant.settings.title', {
    // Beside it stands whether the store shows the assistant.
    heading: needed('appDesigns.field.heading', { fixed: true }),
    ...fields({
      enabled: needed('storeAssistant.settings.enabled'),
      name: needed('storeAssistant.settings.name'),
      daily_conversation_limit: needed('storeAssistant.settings.daily'),
      // The help texts of the greetings count what is typed.
      greeting: { label: 'storeAssistant.settings.greeting', help: undefined },
      greeting_bn: { label: 'storeAssistant.settings.greetingBn', help: undefined },
      handoff: { label: 'storeAssistant.settings.handoff', help: undefined },
    }),
    save: needed('storeAssistant.settings.save'),
  }, { required: true }),
  dates: part('storeAssistant.asked.title', {
    title: inPlace('appDesigns.field.title'),
    kept: inPlace('appDesigns.assistant.kept'),
    from: 'storeAssistant.range.from',
    to: 'storeAssistant.range.to',
    reset: 'appDesigns.assistant.reset',
  }, { gap: 0 }),
  summary: part('storeAssistant.summary.label', values({
    chats: 'storeAssistant.summary.chats',
    handed_off: 'storeAssistant.summary.handedOff',
    standard_replies: 'storeAssistant.summary.standardReplies',
    top_tools: 'storeAssistant.summary.topTools',
  }), { gap: 0 }),
  chats: part('storeAssistant.chats.title', {
    title: inPlace('appDesigns.field.listTitle'),
    search: 'storeAssistant.chats.search',
    filter: wordless('storeAssistant.chats.filter'),
    ...columns({
      started: 'storeAssistant.chats.started',
      first_message: needed('storeAssistant.chats.firstMessage'),
      shopper: 'storeAssistant.chats.shopper',
      language: 'storeAssistant.chats.language',
      messages: 'storeAssistant.chats.messages',
      handed_off: 'storeAssistant.chats.handedOff',
      actions: needed('storeAssistant.chats.actions', { words: false }),
    }),
  }, { gap: 0 }),
}
