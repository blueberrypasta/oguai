import { z } from 'zod'
import {
  createPeriodBuckets,
  round1,
  startOfLocalDay,
  toLocalDateInputValue,
  type AnalyticsPeriod,
  type PeriodBucketBase,
} from './analytics'
import { careNote, isoTime } from './care'
import { formatElapsedKo, formatHHMM } from './glance'

export const MAX_PUMP_ML = 2000
export const NEXT_PUMP_HOURS = 3
export const NEXT_PUMP_MS = NEXT_PUMP_HOURS * 60 * 60 * 1000

export type PumpMetric = 'ml' | 'count'

export const pumpSides = ['left', 'right', 'both'] as const

export interface PumpEntry {
  time: string
  side?: typeof pumpSides[number]
  amountMl?: number
  note?: string
}

export interface PumpRecord {
  id: string
  entry: PumpEntry
  at?: number
}

export interface PumpCounts {
  count: number
  totalMl: number
  measuredCount: number
  missingCount: number
}

export interface PumpCellState {
  status: 'empty' | 'missing' | 'partial' | 'ok'
  value: number
  missingCount: number
  measuredCount: number
  count: number
}

export interface PumpBucketEvent {
  id: string
  ms: number
  timeText: string
  amountMl?: number
  note?: string
}

export interface PumpBucketStats extends PeriodBucketBase, PumpCounts {
  events: PumpBucketEvent[]
}

export interface PumpAnalyticsSummary {
  period: AnalyticsPeriod
  rangeLabel: string
  rangeStartMs: number
  rangeEndMs: number
  buckets: PumpBucketStats[]
  totals: PumpCounts
}

export interface PumpHomeSummary {
  latest: {
    record: PumpRecord
    ms: number
    timeText: string
    dateLabel?: string
    elapsed: string
  } | null
  next: {
    ms: number
    timeText: string
    dateLabel?: string
    isPast: boolean
  } | null
  today: PumpCounts & {
    status: 'empty' | 'missing' | 'partial' | 'ok'
  }
}

export const pumpSchema = z
  .object({
    time: isoTime,
    side: z.enum(pumpSides).optional(),
    amountMl: z.number().finite().min(0).max(MAX_PUMP_ML).optional(),
    note: careNote,
  })
  .strict()

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

function emptyPumpCounts(): PumpCounts {
  return {
    count: 0,
    totalMl: 0,
    measuredCount: 0,
    missingCount: 0,
  }
}

/** Validates a PumpEntry payload from local input or synced state. */
export function isValidPumpEntry(value: unknown): value is PumpEntry {
  return pumpSchema.safeParse(value).success
}

/** Parses an optional pump volume input string, distinguishing blank (missing) from 0 and rejecting invalid values. */
export function parsePumpAmountInput(
  raw: string
): { ok: true; value: number | undefined } | { ok: false; error: string } {
  const trimmed = raw.trim()
  if (trimmed === '') return { ok: true, value: undefined }
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed)) {
    return { ok: false, error: `0~${MAX_PUMP_ML} mL 범위의 숫자를 입력해 주세요.` }
  }
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_PUMP_ML) {
    return { ok: false, error: `0~${MAX_PUMP_ML} mL 범위의 숫자를 입력해 주세요.` }
  }
  return { ok: true, value: parsed }
}

/** Parses a local HTML datetime-local value (YYYY-MM-DDTHH:mm[:ss]) strictly without calendar rollover. */
export function parseLocalDateTimeInput(raw: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(raw.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = match[6] ? Number(match[6]) : 0
  const date = new Date(year, month - 1, day, hour, minute, second, 0)
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day ||
    date.getHours() !== hour ||
    date.getMinutes() !== minute ||
    date.getSeconds() !== second
  ) {
    return null
  }
  return date
}

/** Sorts pump records newest first, breaking identical timestamps deterministically. */
export function sortPumpsNewestFirst(pumps: readonly PumpRecord[]): PumpRecord[] {
  return [...pumps].sort((a, b) => {
    const timeDiff = Date.parse(b.entry.time) - Date.parse(a.entry.time)
    if (timeDiff !== 0) return timeDiff
    const atDiff = (b.at ?? 0) - (a.at ?? 0)
    if (atDiff !== 0) return atDiff
    return b.id.localeCompare(a.id)
  })
}

function relativeDateLabel(target: Date, now: Date): string | undefined {
  const todayIso = toLocalDateInputValue(now)
  const targetIso = toLocalDateInputValue(target)
  if (targetIso === todayIso) return undefined
  const yesterdayIso = toLocalDateInputValue(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))
  if (targetIso === yesterdayIso) return '어제'
  const tomorrowIso = toLocalDateInputValue(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))
  if (targetIso === tomorrowIso) return '내일'
  if (target.getFullYear() === now.getFullYear()) return `${target.getMonth() + 1}.${target.getDate()}`
  return `${target.getFullYear()}.${pad2(target.getMonth() + 1)}.${pad2(target.getDate())}`
}

/** Formats an ISO timestamp as compact local date + HH:mm for pump history rows. */
export function formatPumpDateTime(iso: string, now: Date = new Date()): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const dt = new Date(ms)
  const rel = relativeDateLabel(dt, now)
  const timePart = formatHHMM(dt)
  return `${rel ?? '오늘'} ${timePart}`
}

/** Formats a pump volume while distinguishing recorded 0 mL from missing input. */
export function formatPumpAmount(amountMl: number | undefined): string {
  if (amountMl === undefined || !Number.isFinite(amountMl)) return '용량 미입력'
  return `${round1(amountMl)} mL`
}

function accumulatePump(target: PumpCounts, entry: PumpEntry): void {
  target.count += 1
  if (typeof entry.amountMl === 'number' && Number.isFinite(entry.amountMl) && entry.amountMl >= 0) {
    target.totalMl += entry.amountMl
    target.measuredCount += 1
  } else {
    target.missingCount += 1
  }
}

/** Evaluates pump count/mL state, keeping unmeasured entries distinct from 0 mL. */
export function getPumpCellState(counts: PumpCounts, metric: PumpMetric): PumpCellState {
  if (counts.count === 0) {
    return { status: 'empty', value: 0, missingCount: 0, measuredCount: 0, count: 0 }
  }
  if (metric === 'count') {
    return {
      status: 'ok',
      value: counts.count,
      missingCount: 0,
      measuredCount: counts.measuredCount,
      count: counts.count,
    }
  }
  if (counts.measuredCount === 0) {
    return {
      status: 'missing',
      value: 0,
      missingCount: counts.missingCount,
      measuredCount: 0,
      count: counts.count,
    }
  }
  if (counts.missingCount > 0) {
    return {
      status: 'partial',
      value: round1(counts.totalMl),
      missingCount: counts.missingCount,
      measuredCount: counts.measuredCount,
      count: counts.count,
    }
  }
  return {
    status: 'ok',
    value: round1(counts.totalMl),
    missingCount: 0,
    measuredCount: counts.measuredCount,
    count: counts.count,
  }
}

/** Summarizes latest pump, next +3 elapsed hour time across midnight, and today's count/total mL. */
export function summarizePumpsHome(pumps: readonly PumpRecord[], now: Date): PumpHomeSummary {
  const nowMs = now.getTime()
  const emptyToday = { ...emptyPumpCounts(), status: 'empty' as const }
  if (!Number.isFinite(nowMs)) return { latest: null, next: null, today: emptyToday }

  const todayStart = startOfLocalDay(now)
  const todayStartMs = todayStart.getTime()
  const tomorrowStartMs = new Date(
    todayStart.getFullYear(),
    todayStart.getMonth(),
    todayStart.getDate() + 1,
    0,
    0,
    0,
    0
  ).getTime()

  const nonFuture: PumpRecord[] = []
  const todayCounts = emptyPumpCounts()

  for (const record of pumps) {
    if (!isValidPumpEntry(record.entry)) continue
    const ms = Date.parse(record.entry.time)
    if (!Number.isFinite(ms)) continue
    if (ms >= todayStartMs && ms < tomorrowStartMs) {
      accumulatePump(todayCounts, record.entry)
    }
    if (ms <= nowMs) {
      nonFuture.push(record)
    }
  }

  const todayState = getPumpCellState(todayCounts, 'ml')
  const todaySummary = {
    count: todayCounts.count,
    totalMl: round1(todayCounts.totalMl),
    measuredCount: todayCounts.measuredCount,
    missingCount: todayCounts.missingCount,
    status: todayState.status,
  }

  if (nonFuture.length === 0) {
    return { latest: null, next: null, today: todaySummary }
  }

  const latestRecord = sortPumpsNewestFirst(nonFuture)[0]
  const latestMs = Date.parse(latestRecord.entry.time)
  const latestDate = new Date(latestMs)
  const latestDateLabel = relativeDateLabel(latestDate, now)

  const nextMs = latestMs + NEXT_PUMP_MS
  const nextDate = new Date(nextMs)
  const nextRel = relativeDateLabel(nextDate, now)
  const nextDateLabel = nextRel ?? (latestDateLabel !== undefined ? '오늘' : undefined)

  return {
    latest: {
      record: latestRecord,
      ms: latestMs,
      timeText: formatHHMM(latestDate),
      dateLabel: latestDateLabel,
      elapsed: formatElapsedKo(nowMs - latestMs),
    },
    next: {
      ms: nextMs,
      timeText: formatHHMM(nextDate),
      dateLabel: nextDateLabel,
      isPast: nextMs <= nowMs,
    },
    today: todaySummary,
  }
}

/** Aggregates pump records into hour/day/week/month buckets aligned with Care analytics. */
export function buildPumpAnalytics(
  pumps: readonly PumpRecord[],
  period: AnalyticsPeriod,
  anchor: Date
): PumpAnalyticsSummary {
  const { buckets: baseBuckets, rangeLabel } = createPeriodBuckets(period, anchor)
  const buckets: PumpBucketStats[] = baseBuckets.map((b) => ({
    ...b,
    ...emptyPumpCounts(),
    events: [],
  }))
  const rangeStartMs = buckets[0].startMs
  const rangeEndMs = buckets[buckets.length - 1].endMs
  const totals = emptyPumpCounts()

  for (const record of pumps) {
    if (!isValidPumpEntry(record.entry)) continue
    const ms = Date.parse(record.entry.time)
    if (!Number.isFinite(ms) || ms < rangeStartMs || ms >= rangeEndMs) continue

    let bucket: PumpBucketStats | undefined
    if (period === 'hour') {
      bucket = buckets[new Date(ms).getHours()]
    } else {
      for (const candidate of buckets) {
        if (ms >= candidate.startMs && ms < candidate.endMs) {
          bucket = candidate
          break
        }
      }
    }
    if (!bucket) continue

    accumulatePump(bucket, record.entry)
    accumulatePump(totals, record.entry)
    bucket.events.push({
      id: record.id,
      ms,
      timeText: formatHHMM(new Date(ms)),
      amountMl: record.entry.amountMl,
      note: record.entry.note,
    })
  }

  for (const bucket of buckets) {
    bucket.totalMl = round1(bucket.totalMl)
    bucket.events.sort((a, b) => a.ms - b.ms || a.id.localeCompare(b.id))
  }
  totals.totalMl = round1(totals.totalMl)

  return {
    period,
    rangeLabel,
    rangeStartMs,
    rangeEndMs,
    buckets,
    totals,
  }
}
