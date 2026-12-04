import type { festivals } from '@/i18n/en/festivals'

/*
 * The words of Online store → Festivals live in the admin dictionaries (BN3b: `festivals.*` in
 * src/i18n/en|bn/festivals.ts) and follow the admin's language. The screen keeps its short keys
 * ("day.in"); `useFestivalText` adds the namespace.
 */

export type FestivalMessageKey = keyof typeof festivals extends infer K ? (K extends `festivals.${infer Short}` ? Short : never) : never
