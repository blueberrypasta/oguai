export type AnalyticsPeriod = 'hour' | 'day' | 'week' | 'month'
export type IntakeMetric = 'ml' | 'min' | 'count'
import { feedingDurationMin, type CareEntry } from './care'
import { feedingMinute, mixedBottles } from './bottleSessions'

export type { CareEntry }

export interface AnalyticsCounts {
  feedingCount: number
  bottleCount: number
  mixedCount: number
  formulaCount: number
  pumpedCount: number
  formulaMl: number
  pumpedMl: number
  bottleMl: number
  bottleMissingCount: number
  breastCount: number
  breastMin: number
  breastMissingCount: number
  diaperCount: number
  peeOnlyCount: number
  poopOnlyCount: number
  bothCount: number
  peeCount: number
  poopCount: number
}

export interface BucketStats extends AnalyticsCounts {
  key: string
  label: string
  shortLabel: string
  startMs: number
  endMs: number
}

export interface AnalyticsSummary {
  period: AnalyticsPeriod
  rangeLabel: string
  rangeStartMs: number
  rangeEndMs: number
  buckets: BucketStats[]
  totals: AnalyticsCounts
}

export interface IntakeCellState {
  status: 'empty' | 'none' | 'missing' | 'partial' | 'ok'
  value: number
  missingCount: number
  entryCount: number
}

const DAY_NAMES = ['월', '화', '수', '목', '금', '토', '일'] as const
const FULL_WEEK_DAYS = ['일', '월', '화', '수', '목', '금', '토'] as const

function emptyCounts(): AnalyticsCounts {
  return {
    feedingCount: 0,
    bottleCount: 0,
    mixedCount: 0,
    formulaCount: 0,
    pumpedCount: 0,
    formulaMl: 0,
    pumpedMl: 0,
    bottleMl: 0,
    bottleMissingCount: 0,
    breastCount: 0,
    breastMin: 0,
    breastMissingCount: 0,
    diaperCount: 0,
    peeOnlyCount: 0,
    poopOnlyCount: 0,
    bothCount: 0,
    peeCount: 0,
    poopCount: 0,
  }
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10
}

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0)
}

export function startOfLocalWeekMonday(date: Date): Date {
  const offsetFromMonday = (date.getDay() + 6) % 7
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - offsetFromMonday, 0, 0, 0, 0)
}

export function toLocalDateInputValue(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export function parseLocalDateInput(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (!match) return null
  const y = Number(match[1])
  const m = Number(match[2])
  const d = Number(match[3])
  const date = new Date(y, m - 1, d, 0, 0, 0, 0)
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
    return null
  }
  return date
}

export function shiftAnchorDate(anchor: Date, period: AnalyticsPeriod, delta: number): Date {
  const y = anchor.getFullYear()
  const m = anchor.getMonth()
  const d = anchor.getDate()
  if (period === 'hour') return new Date(y, m, d + delta, 0, 0, 0, 0)
  if (period === 'day') return new Date(y, m, d + delta * 7, 0, 0, 0, 0)
  if (period === 'week') return new Date(y, m, d + delta * 56, 0, 0, 0, 0)
  const targetYear = y + delta
  const lastDay = new Date(targetYear, m + 1, 0).getDate()
  return new Date(targetYear, m, Math.min(d, lastDay), 0, 0, 0, 0)
}

export function isSamePeriod(a: Date, b: Date, period: AnalyticsPeriod): boolean {
  if (period === 'hour') {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  }
  if (period === 'day' || period === 'week') {
    return startOfLocalWeekMonday(a).getTime() === startOfLocalWeekMonday(b).getTime()
  }
  return a.getFullYear() === b.getFullYear()
}

export function isSameLocalDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

export function clampAnchorToNow(date: Date, now: Date): Date {
  const day = startOfLocalDay(date)
  const today = startOfLocalDay(now)
  return day.getTime() > today.getTime() ? today : day
}

export function canStepForward(anchor: Date, period: AnalyticsPeriod, now: Date): boolean {
  if (period === 'hour') {
    return startOfLocalDay(anchor).getTime() < startOfLocalDay(now).getTime()
  }
  if (period === 'day' || period === 'week') {
    return startOfLocalWeekMonday(anchor).getTime() < startOfLocalWeekMonday(now).getTime()
  }
  return anchor.getFullYear() < now.getFullYear()
}

export interface PeriodDisplayMeta {
  primaryLabel: string
  subtitle: string
  badge: string | null
  prevLabel: string
  nextLabel: string
}

export function getPeriodDisplay(
  anchor: Date,
  period: AnalyticsPeriod,
  now: Date,
  summary: AnalyticsSummary
): PeriodDisplayMeta {
  const base = startOfLocalDay(anchor)
  const today = startOfLocalDay(now)
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1, 0, 0, 0, 0)
  const atNow = isSamePeriod(base, today, period)

  if (period === 'hour') {
    const weekday = FULL_WEEK_DAYS[base.getDay()]
    const badge = isSameLocalDay(base, today) ? '오늘' : isSameLocalDay(base, yesterday) ? '어제' : null
    return {
      primaryLabel: `${base.getMonth() + 1}월 ${base.getDate()}일 (${weekday})`,
      subtitle: `${base.getFullYear()}년 ${base.getMonth() + 1}월 ${base.getDate()}일 ${weekday}요일 · 시간대별`,
      badge,
      prevLabel: '이전 날',
      nextLabel: '다음 날',
    }
  }

  if (period === 'day') {
    const mon = new Date(summary.buckets[0].startMs)
    const sun = new Date(summary.buckets[summary.buckets.length - 1].startMs)
    return {
      primaryLabel: `${mon.getMonth() + 1}.${pad2(mon.getDate())} ~ ${sun.getMonth() + 1}.${pad2(sun.getDate())}`,
      subtitle: `${summary.rangeLabel} · 월~일 7일간`,
      badge: atNow ? '이번 주' : null,
      prevLabel: '이전 주',
      nextLabel: '다음 주',
    }
  }

  if (period === 'week') {
    const firstStart = new Date(summary.buckets[0].startMs)
    const lastStart = new Date(summary.buckets[summary.buckets.length - 1].startMs)
    const lastSun = new Date(lastStart.getFullYear(), lastStart.getMonth(), lastStart.getDate() + 6, 0, 0, 0, 0)
    return {
      primaryLabel: `${firstStart.getMonth() + 1}.${pad2(firstStart.getDate())} ~ ${lastSun.getMonth() + 1}.${pad2(lastSun.getDate())}`,
      subtitle: `${firstStart.getFullYear()}.${pad2(firstStart.getMonth() + 1)}.${pad2(firstStart.getDate())} ~ ${pad2(lastSun.getMonth() + 1)}.${pad2(lastSun.getDate())} · 8주간 추이`,
      badge: atNow ? '최근 8주' : null,
      prevLabel: '이전 8주',
      nextLabel: '다음 8주',
    }
  }

  const y = base.getFullYear()
  return {
    primaryLabel: `${y}년`,
    subtitle: `${y}년 1~12월 · 월별 합계`,
    badge: atNow ? '올해' : null,
    prevLabel: '이전 해',
    nextLabel: '다음 해',
  }
}

export interface PeriodBucketBase {
  key: string
  label: string
  shortLabel: string
  startMs: number
  endMs: number
}

export function createPeriodBuckets(
  period: AnalyticsPeriod,
  anchor: Date
): { buckets: PeriodBucketBase[]; rangeLabel: string } {
  const base = startOfLocalDay(anchor)

  if (period === 'hour') {
    const y = base.getFullYear()
    const m = base.getMonth()
    const d = base.getDate()
    const buckets: PeriodBucketBase[] = []
    for (let h = 0; h < 24; h++) {
      const start = new Date(y, m, d, h, 0, 0, 0)
      const end = new Date(y, m, d, h + 1, 0, 0, 0)
      buckets.push({
        key: `${y}-${pad2(m + 1)}-${pad2(d)}T${pad2(h)}`,
        label: `${pad2(h)}시`,
        shortLabel: `${h}`,
        startMs: start.getTime(),
        endMs: end.getTime(),
      })
    }
    const rangeLabel = `${y}년 ${m + 1}월 ${d}일 (${FULL_WEEK_DAYS[base.getDay()]})`
    return { buckets, rangeLabel }
  }

  if (period === 'day') {
    const mon = startOfLocalWeekMonday(base)
    const buckets: PeriodBucketBase[] = []
    for (let i = 0; i < 7; i++) {
      const start = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i, 0, 0, 0, 0)
      const end = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i + 1, 0, 0, 0, 0)
      buckets.push({
        key: toLocalDateInputValue(start),
        label: `${start.getMonth() + 1}/${start.getDate()} (${DAY_NAMES[i]})`,
        shortLabel: DAY_NAMES[i],
        startMs: start.getTime(),
        endMs: end.getTime(),
      })
    }
    const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6, 0, 0, 0, 0)
    const rangeLabel = `${mon.getFullYear()}.${pad2(mon.getMonth() + 1)}.${pad2(mon.getDate())} ~ ${pad2(sun.getMonth() + 1)}.${pad2(sun.getDate())}`
    return { buckets, rangeLabel }
  }

  if (period === 'week') {
    const endMon = startOfLocalWeekMonday(base)
    const buckets: PeriodBucketBase[] = []
    for (let i = 0; i < 8; i++) {
      const start = new Date(endMon.getFullYear(), endMon.getMonth(), endMon.getDate() + (i - 7) * 7, 0, 0, 0, 0)
      const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7, 0, 0, 0, 0)
      buckets.push({
        key: toLocalDateInputValue(start),
        label: `${start.getMonth() + 1}/${start.getDate()}주`,
        shortLabel: `${start.getMonth() + 1}/${start.getDate()}`,
        startMs: start.getTime(),
        endMs: end.getTime(),
      })
    }
    const firstStart = new Date(buckets[0].startMs)
    const lastSun = new Date(endMon.getFullYear(), endMon.getMonth(), endMon.getDate() + 6, 0, 0, 0, 0)
    const rangeLabel = `${firstStart.getFullYear()}.${pad2(firstStart.getMonth() + 1)}.${pad2(firstStart.getDate())} ~ ${pad2(lastSun.getMonth() + 1)}.${pad2(lastSun.getDate())} (8주)`
    return { buckets, rangeLabel }
  }

  const y = base.getFullYear()
  const buckets: PeriodBucketBase[] = []
  for (let m = 0; m < 12; m++) {
    const start = new Date(y, m, 1, 0, 0, 0, 0)
    const end = new Date(y, m + 1, 1, 0, 0, 0, 0)
    buckets.push({
      key: `${y}-${pad2(m + 1)}`,
      label: `${m + 1}월`,
      shortLabel: `${m + 1}`,
      startMs: start.getTime(),
      endMs: end.getTime(),
    })
  }
  return { buckets, rangeLabel: `${y}년 (1~12월)` }
}

function createBuckets(period: AnalyticsPeriod, anchor: Date): { buckets: BucketStats[]; rangeLabel: string } {
  const { buckets: baseBuckets, rangeLabel } = createPeriodBuckets(period, anchor)
  return {
    buckets: baseBuckets.map((b) => ({ ...b, ...emptyCounts() })),
    rangeLabel,
  }
}

function isPositiveNum(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function accumulateEntry(target: AnalyticsCounts, entry: CareEntry): void {
  if (entry.kind === 'feeding') {
    target.feedingCount += 1
    if (entry.method === 'formula') {
      target.formulaCount += 1
      target.bottleCount += 1
      if (isPositiveNum(entry.amountMl)) {
        target.formulaMl += entry.amountMl
        target.bottleMl += entry.amountMl
      } else {
        target.bottleMissingCount += 1
      }
      return
    }
    if (entry.method === 'pumped') {
      target.pumpedCount += 1
      target.bottleCount += 1
      if (isPositiveNum(entry.amountMl)) {
        target.pumpedMl += entry.amountMl
        target.bottleMl += entry.amountMl
      } else {
        target.bottleMissingCount += 1
      }
      return
    }
    target.breastCount += 1
    const durationMin = feedingDurationMin(entry)
    if (durationMin !== undefined) {
      target.breastMin += durationMin
    } else {
      target.breastMissingCount += 1
    }
    return
  }

  target.diaperCount += 1
  if (entry.diaperType === 'pee') {
    target.peeOnlyCount += 1
    target.peeCount += 1
  } else if (entry.diaperType === 'poop') {
    target.poopOnlyCount += 1
    target.poopCount += 1
  } else if (entry.diaperType === 'both') {
    target.bothCount += 1
    target.peeCount += 1
    target.poopCount += 1
  }
}

export function buildAnalytics(
  entries: readonly CareEntry[],
  period: AnalyticsPeriod,
  anchor: Date
): AnalyticsSummary {
  const { buckets, rangeLabel } = createBuckets(period, anchor)
  const rangeStartMs = buckets[0].startMs
  const rangeEndMs = buckets[buckets.length - 1].endMs
  const totals = emptyCounts()
  const inRange = entries.filter(entry => {
    const ms = Date.parse(entry.time)
    return ms >= rangeStartMs && ms < rangeEndMs
  })
  const pairs = mixedBottles(inRange)

  for (const entry of inRange) {
    const ms = Date.parse(entry.time)
    if (!Number.isFinite(ms) || ms < rangeStartMs || ms >= rangeEndMs) continue

    let bucket: BucketStats | undefined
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

    accumulateEntry(bucket, entry)
    accumulateEntry(totals, entry)

    // Keep component volumes and missing counts; subtract only the duplicate session count.
    if (entry.kind === 'feeding' && entry.method === 'pumped' && pairs.has(feedingMinute(ms))) {
      for (const target of [bucket, totals]) {
        target.feedingCount -= 1
        target.bottleCount -= 1
        target.mixedCount += 1
      }
    }
  }

  return {
    period,
    rangeLabel,
    rangeStartMs,
    rangeEndMs,
    buckets,
    totals,
  }
}

export function getIntakeCellState(counts: AnalyticsCounts, metric: IntakeMetric): IntakeCellState {
  if (counts.feedingCount === 0) {
    return { status: 'empty', value: 0, missingCount: 0, entryCount: 0 }
  }
  if (metric === 'count') {
    return { status: 'ok', value: counts.feedingCount, missingCount: 0, entryCount: counts.feedingCount }
  }
  if (metric === 'ml') {
    if (counts.bottleCount === 0) {
      return { status: 'none', value: 0, missingCount: 0, entryCount: 0 }
    }
    const val = round1(counts.bottleMl)
    if (counts.bottleMissingCount > 0) {
      return {
        status: val > 0 ? 'partial' : 'missing',
        value: val,
        missingCount: counts.bottleMissingCount,
        entryCount: counts.bottleCount,
      }
    }
    return { status: 'ok', value: val, missingCount: 0, entryCount: counts.bottleCount }
  }

  if (counts.breastCount === 0) {
    return { status: 'none', value: 0, missingCount: 0, entryCount: 0 }
  }
  const val = round1(counts.breastMin)
  if (counts.breastMissingCount > 0) {
    return {
      status: val > 0 ? 'partial' : 'missing',
      value: val,
      missingCount: counts.breastMissingCount,
      entryCount: counts.breastCount,
    }
  }
  return { status: 'ok', value: val, missingCount: 0, entryCount: counts.breastCount }
}
