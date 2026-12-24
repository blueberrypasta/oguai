import { z } from 'zod'
import { careNote, dateInZone, isoTime } from './care'
import { addDays } from './leaps'
import type { RecordValue } from './merge'

export const sleepKinds = ['nap', 'night'] as const
export const sleepLabels = {nap: '낮잠', night: '밤잠'}
export const sleepSchema = z.object({
  start: isoTime,
  end: isoTime.optional(),
  kind: z.enum(sleepKinds),
  note: careNote,
  source: z.enum(['app', 'gemini', 'mcp', 'shortcut']).optional(),
}).strict().refine(entry => entry.end === undefined || Date.parse(entry.end) > Date.parse(entry.start))
export type SleepEntry = z.infer<typeof sleepSchema>
export const isValidSleepEntry = (value: unknown): value is SleepEntry => sleepSchema.safeParse(value).success

export function activeSleep(sleeps: Record<string, RecordValue<SleepEntry>> = {}) {
  return Object.entries(sleeps)
    .flatMap(([id, {value}]) => value && !value.end ? [{id, entry: value}] : [])
    .sort((a, b) => Date.parse(b.entry.start) - Date.parse(a.entry.start) || a.id.localeCompare(b.id))[0] ?? null
}

export function sleepDurationMin(entry: SleepEntry, now = new Date()) {
  return Math.max(0, Math.floor(((entry.end ? Date.parse(entry.end) : +now) - Date.parse(entry.start)) / 60000))
}

/** Find the first instant of a calendar day, including on DST transition days. */
function zonedMidnight(day: string, zone?: string) {
  if (!zone) return +new Date(day + 'T00:00:00')
  const utc = Date.parse(day + 'T00:00:00Z')
  let lo = utc - 36 * 3600000, hi = utc + 36 * 3600000
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (dateInZone(new Date(mid), zone) < day) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function sleepDayBounds(day: string, zone?: string) {
  return [zonedMidnight(day, zone), zonedMidnight(addDays(day, 1), zone)] as const
}

/** Union overlapping records so duplicated sleep does not inflate the total. */
export function sleepIntervals(entries: readonly SleepEntry[], from: number, to: number) {
  const ranges = entries.map(entry => ({
    start: Math.max(from, Date.parse(entry.start)),
    end: Math.min(to, entry.end ? Date.parse(entry.end) : to),
  })).filter(({start, end}) => end > start).sort((a, b) => a.start - b.start)
  const merged: typeof ranges = []
  for (const range of ranges) {
    const last = merged.at(-1)
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end)
    else merged.push(range)
  }
  return merged
}

export function summarizeSleep(sleeps: Record<string, RecordValue<SleepEntry>> = {}, now = new Date(), zone?: string, day = dateInZone(now, zone)) {
  const [from, until] = sleepDayBounds(day, zone)
  const to = Math.min(until, +now)
  const entries = Object.values(sleeps).flatMap(({value}) => value ? [value] : [])
  const intervals = sleepIntervals(entries, from, to)
  const totalMin = Math.floor(intervals.reduce((sum, range) => sum + range.end - range.start, 0) / 60000)
  const counts = {nap: 0, night: 0}
  for (const entry of entries) {
    const start = Date.parse(entry.start)
    const end = entry.end ? Date.parse(entry.end) : +now
    if (start < until && start <= +now && (end > from || (!entry.end && start === from && start === +now))) counts[entry.kind]++
  }
  const lastEnded = Math.max(-Infinity, ...entries.flatMap(entry => entry.end && Date.parse(entry.end) <= +now ? [Date.parse(entry.end)] : []))
  const gaps = intervals.slice(1).map((range, i) => range.start - intervals[i].end)
  return {
    totalMin, napCount: counts.nap, nightCount: counts.night,
    awakeMin: Math.max(0, Math.floor((to - from) / 60000) - totalMin),
    lastElapsedMin: Number.isFinite(lastEnded) ? Math.floor((+now - lastEnded) / 60000) : null,
    averageWakeMin: gaps.length ? Math.round(gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length / 60000) : null,
  }
}
