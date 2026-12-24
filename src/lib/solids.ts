import { z } from 'zod'
import { careNote, isoTime } from './care'

const name = z.string().trim().min(1).max(80)
const grams = z.number().positive().max(2000)
export const reactions = ['none', 'mild', 'allergy'] as const
export const reactionLabels = {none: '없음', mild: '가벼운 반응', allergy: '알레르기'}
export const foodStockSchema = z.object({
  name, unitGrams: grams, count: z.number().int().min(0).max(9999), note: careNote,
}).strict()
export const solidSchema = z.object({
  time: isoTime, note: careNote,
  items: z.array(z.object({
    name, grams: grams.optional(), firstTry: z.boolean().optional(), reaction: z.enum(reactions).optional(),
  }).strict()).min(1).max(30),
}).strict()
export type FoodStockItem = z.infer<typeof foodStockSchema>
export type SolidEntry = z.infer<typeof solidSchema>
export const isValidFoodStockItem = (value: unknown): value is FoodStockItem => foodStockSchema.safeParse(value).success
export const isValidSolidEntry = (value: unknown): value is SolidEntry => solidSchema.safeParse(value).success
export function summarizeSolids(entries: readonly SolidEntry[]) {
  const items = entries.flatMap(entry => entry.items)
  const measured = items.filter(item => item.grams !== undefined)
  return {
    count: entries.length, items, measured: measured.length,
    totalGrams: Math.round(measured.reduce((sum, item) => sum + (item.grams ?? 0), 0) * 10) / 10,
  }
}
