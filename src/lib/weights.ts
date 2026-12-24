import { z } from 'zod'
import { startOfLocalDay, toLocalDateInputValue } from './analytics'
import { careNote, isoTime } from './care'
import { validDate } from './leaps'

export const MIN_WEIGHT_KG = 0.5
export const MAX_WEIGHT_KG = 30
export const LB_TO_KG = 0.45359237
export const LEGACY_WEIGHT_ID = 'legacy-formula-ref'

export type WeightUnit = 'kg' | 'lb'

export interface WeightEntry {
  weightKg: number
  time: string
  note?: string
}

export interface WeightRecord {
  id: string
  entry: WeightEntry
  at?: number
}

export const weightSchema = z
  .object({
    weightKg: z.number().finite().min(MIN_WEIGHT_KG).max(MAX_WEIGHT_KG),
    time: isoTime,
    note: careNote,
  })
  .strict()

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

/** Validates a WeightEntry payload from local input or synced state. */
export function isValidWeightEntry(value: unknown): value is WeightEntry {
  return weightSchema.safeParse(value).success
}

/** Converts a YYYY-MM-DD date to local midnight ISO string with timezone offset. */
export function localStartOfDayISO(isoDate: string): string {
  if (!validDate(isoDate)) return ''
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(y, m - 1, d, 0, 0, 0, 0)
  const offMin = -dt.getTimezoneOffset()
  const sign = offMin >= 0 ? '+' : '-'
  const absMin = Math.abs(offMin)
  return `${isoDate}T00:00:00${sign}${pad2(Math.floor(absMin / 60))}:${pad2(absMin % 60)}`
}

/** Formats a Date for an HTML datetime-local input (YYYY-MM-DDTHH:mm). */
export function toLocalDateTimeInputValue(date: Date): string {
  return `${toLocalDateInputValue(date)}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

/** Formats an ISO timestamp as local YYYY-MM-DD. */
export function formatWeightDate(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  return toLocalDateInputValue(new Date(ms))
}

/** Formats an ISO timestamp as compact local M.D or YYYY.MM.DD with HH:mm. */
export function formatWeightDateTime(iso: string, todayIso?: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const dt = new Date(ms)
  const dateIso = toLocalDateInputValue(dt)
  const timePart = `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`
  if (todayIso && dateIso === todayIso) return `오늘 ${timePart}`
  const currentYear = todayIso ? todayIso.slice(0, 4) : String(new Date().getFullYear())
  if (dateIso.slice(0, 4) === currentYear) {
    return `${dt.getMonth() + 1}.${dt.getDate()} ${timePart}`
  }
  return `${dt.getFullYear()}.${pad2(dt.getMonth() + 1)}.${pad2(dt.getDate())} ${timePart}`
}

/** Sorts weight records newest first, breaking identical timestamps deterministically. */
export function sortWeightsNewestFirst(weights: readonly WeightRecord[]): WeightRecord[] {
  return [...weights].sort((a, b) => {
    const timeDiff = Date.parse(b.entry.time) - Date.parse(a.entry.time)
    if (timeDiff !== 0) return timeDiff
    const atDiff = (b.at ?? 0) - (a.at ?? 0)
    if (atDiff !== 0) return atDiff
    return b.id.localeCompare(a.id)
  })
}

export interface DayWeightSelection {
  active: WeightRecord | null
  earliest: WeightRecord | null
  hasAnyNonFuture: boolean
}

/**
 * Picks the latest non-future weight measurement on or before the end of selectedDay
 * (for today, capped at `now`), ignoring any future entries.
 */
export function selectWeightForDay(
  weights: readonly WeightRecord[],
  selectedDay: Date,
  now: Date
): DayWeightSelection {
  const dayStart = startOfLocalDay(selectedDay)
  const nextDayStartMs = new Date(
    dayStart.getFullYear(),
    dayStart.getMonth(),
    dayStart.getDate() + 1,
    0,
    0,
    0,
    0
  ).getTime()
  const nowMs = now.getTime()

  const nonFuture: WeightRecord[] = []
  for (const record of weights) {
    if (!isValidWeightEntry(record.entry)) continue
    const ms = Date.parse(record.entry.time)
    if (!Number.isFinite(ms) || ms > nowMs) continue
    nonFuture.push(record)
  }

  if (nonFuture.length === 0) {
    return { active: null, earliest: null, hasAnyNonFuture: false }
  }

  const sortedNewest = sortWeightsNewestFirst(nonFuture)
  const earliest = sortedNewest[sortedNewest.length - 1]
  const active =
    sortedNewest.find((record) => Date.parse(record.entry.time) < nextDayStartMs) ?? null

  return {
    active,
    earliest,
    hasAnyNonFuture: true,
  }
}
