import { z } from 'zod'
import { careNote, isoTime } from './care'

export const CM_PER_INCH = 2.54
export type HeightUnit = 'cm' | 'in'
export const heightSchema = z.object({heightCm: z.number().min(25).max(150), time: isoTime, note: careNote}).strict()
export type HeightEntry = z.infer<typeof heightSchema>
export const isValidHeightEntry = (value: unknown): value is HeightEntry => heightSchema.safeParse(value).success
export const heightInUnit = (cm: number, unit: HeightUnit) => unit === 'in' ? cm / CM_PER_INCH : cm
export const heightToCm = (value: number, unit: HeightUnit) => unit === 'in' ? value * CM_PER_INCH : value

export function latestHeight(entries: readonly HeightEntry[], now = new Date()) {
  return entries.reduce<HeightEntry | null>((latest, entry) => {
    const ms = Date.parse(entry.time)
    return ms <= +now && (!latest || ms > Date.parse(latest.time)) ? entry : latest
  }, null)
}
