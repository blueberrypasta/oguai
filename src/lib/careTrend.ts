import { getIntakeCellState, round1, startOfLocalDay, toLocalDateInputValue, type AnalyticsPeriod, type BucketStats, type CareEntry } from './analytics'
import { feedingDurationMin } from './care'
import { groupBottleSessions } from './bottleSessions'
import {
  AAP_FIRST_WEEK_MAX_ML,
  AAP_FIRST_WEEK_MIN_ML,
  AAP_USUAL_UPPER_ML,
  addCalendarMonths,
  computeRawAapDailyMl,
  isValidFormulaRef,
} from './formula'
import { daysBetween, validDate } from './leaps'
import type { Profile } from './merge'
import { LEGACY_WEIGHT_ID, localStartOfDayISO, selectWeightForDay, type WeightRecord } from './weights'

export type TrendMetric = 'ml' | 'perFeed' | 'feed' | 'pee' | 'poop'

export interface PerFeedingStats {
  count: number
  missingCount: number
  avgMl: number | null
  minMl: number | null
  maxMl: number | null
}

export type AapGraphRef =
  | { kind: 'none' }
  | { kind: 'hint'; text: string }
  | { kind: 'line'; points: { index: number; value: number }[]; latestValue: number; label: string; detail: string }
  | { kind: 'band'; min: number; max: number; label: string; detail: string }
  | { kind: 'daily_progress'; dailyRefMl: number; totalMl: number; label: string; detail: string }

function isMeasuredAmount(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

export function careTrendValue(bucket: BucketStats, metric: TrendMetric, nowMs: number): number | null {
  if (bucket.startMs > nowMs) return null
  if (metric === 'ml' || metric === 'perFeed') {
    const state = getIntakeCellState(bucket, 'ml')
    if (state.status !== 'ok') return null
    return metric === 'ml' ? state.value : bucket.bottleCount > 0 ? round1(bucket.bottleMl / bucket.bottleCount) : null
  }
  if (metric === 'feed') return bucket.feedingCount || null
  if (!bucket.diaperCount) return null
  return metric === 'pee' ? bucket.peeCount : bucket.poopCount
}

export function summarizePerFeeding(
  entries: readonly CareEntry[],
  rangeStartMs: number,
  rangeEndMs: number,
  nowMs: number,
): PerFeedingStats {
  const bottles = entries.filter(entry => {
    if (entry.kind !== 'feeding' || (entry.method !== 'formula' && entry.method !== 'pumped')) return false
    const ms = Date.parse(entry.time)
    return Number.isFinite(ms) && ms >= rangeStartMs && ms < rangeEndMs && ms <= nowMs
  })
  const sessions = groupBottleSessions(bottles)
  const measured: number[] = []
  let missingCount = 0
  for (const session of sessions) {
    if (session.entries.every(entry => entry.kind === 'feeding' && isMeasuredAmount(entry.amountMl))) {
      const sum = session.entries.reduce((total, entry) => total + (entry.kind === 'feeding' ? entry.amountMl! : 0), 0)
      measured.push(round1(sum))
    } else {
      missingCount += 1
    }
  }
  if (!measured.length) return { count: 0, missingCount, avgMl: null, minMl: null, maxMl: null }
  const total = measured.reduce((sum, value) => sum + value, 0)
  return {
    count: measured.length,
    missingCount,
    avgMl: round1(total / measured.length),
    minMl: round1(Math.min(...measured)),
    maxMl: round1(Math.max(...measured)),
  }
}

function effectiveWeightList(profile?: Profile | null, weights?: readonly WeightRecord[]): readonly WeightRecord[] {
  if (weights && weights.length > 0) return weights
  const legacyRef = isValidFormulaRef(profile?.formulaRef) ? profile.formulaRef : null
  if (legacyRef && (!weights || weights.length === 0)) {
    return [{
      id: LEGACY_WEIGHT_ID,
      entry: { weightKg: legacyRef.weightKg, time: localStartOfDayISO(legacyRef.measuredOn) },
    }]
  }
  return weights ?? []
}

function dailyRefForDate(
  day: Date,
  now: Date,
  birth: string | null,
  weights: readonly WeightRecord[],
): { status: 'before_birth' | 'first_week' | 'over_6m' | 'no_weight' | 'ok'; dailyMl?: number; weightKg?: number; capped?: boolean } {
  const iso = toLocalDateInputValue(day)
  const ageDays = birth ? daysBetween(birth, iso) : null
  if (ageDays !== null && ageDays < 0) return { status: 'before_birth' }
  if (ageDays !== null && ageDays < 7) return { status: 'first_week' }
  if (birth && iso >= addCalendarMonths(birth, 6)) return { status: 'over_6m' }
  const { active } = selectWeightForDay(weights, day, now)
  if (!active) return { status: 'no_weight' }
  const raw = computeRawAapDailyMl(active.entry.weightKg)
  const capped = raw > AAP_USUAL_UPPER_ML
  return { status: 'ok', dailyMl: capped ? AAP_USUAL_UPPER_ML : Math.round(raw), weightKg: active.entry.weightKg, capped }
}

export function resolveAapGraphRef({
  period,
  metric,
  buckets,
  anchor,
  now,
  profile,
  weights,
  dayTotalMl = 0,
}: {
  period: AnalyticsPeriod
  metric: TrendMetric
  buckets: readonly BucketStats[]
  anchor: Date
  now: Date
  profile?: Profile | null
  weights?: readonly WeightRecord[]
  dayTotalMl?: number
}): AapGraphRef {
  if (metric !== 'ml' && metric !== 'perFeed') return { kind: 'none' }
  const birth = profile?.birth && validDate(profile.birth) ? profile.birth : null
  const list = effectiveWeightList(profile, weights)
  const nowMs = now.getTime()

  if (metric === 'perFeed') {
    const info = dailyRefForDate(anchor, now, birth, list)
    if (info.status === 'first_week') {
      return {
        kind: 'band',
        min: AAP_FIRST_WEEK_MIN_ML,
        max: AAP_FIRST_WEEK_MAX_ML,
        label: `AAP 첫 주 1회 참고 ${AAP_FIRST_WEEK_MIN_ML}–${AAP_FIRST_WEEK_MAX_ML} mL`,
        detail: '생후 첫 주 AAP 1회 참고 범위예요(목표·할당량 아님).',
      }
    }
    if (info.status === 'ok' && info.dailyMl) {
      const min = Math.round(info.dailyMl / 8)
      const max = Math.round(info.dailyMl / 6)
      return {
        kind: 'band',
        min,
        max,
        label: `AAP 하루 기준 환산 ${min}–${max} mL/회`,
        detail: `체중 ${info.weightKg}kg 기준 AAP 하루 약 ${info.dailyMl} mL를 하루 6~8회로 나눈 참고 범위예요.`,
      }
    }
    if (info.status === 'no_weight') {
      return { kind: 'hint', text: '체중을 기록하면 1회량 그래프에 AAP 참고 범위가 함께 표시돼요.' }
    }
    return { kind: 'none' }
  }

  // metric === 'ml'
  if (period === 'hour') {
    const info = dailyRefForDate(anchor, now, birth, list)
    if (info.status === 'first_week') {
      return {
        kind: 'band',
        min: AAP_FIRST_WEEK_MIN_ML,
        max: AAP_FIRST_WEEK_MAX_ML,
        label: `AAP 첫 주 1회 참고 ${AAP_FIRST_WEEK_MIN_ML}–${AAP_FIRST_WEEK_MAX_ML} mL`,
        detail: '생후 첫 주 AAP 1회 참고 범위예요(목표·할당량 아님).',
      }
    }
    if (info.status === 'ok' && info.dailyMl) {
      return {
        kind: 'daily_progress',
        dailyRefMl: info.dailyMl,
        totalMl: round1(dayTotalMl),
        label: info.capped ? `AAP 하루 상한 참고 약 ${info.dailyMl} mL` : `AAP 하루 참고 약 ${info.dailyMl} mL`,
        detail: `체중 ${info.weightKg}kg 기준 24시간 참고치(분유 단독 기준 · 참고용).`,
      }
    }
    if (info.status === 'no_weight') {
      return { kind: 'hint', text: '체중을 기록하면 AAP 하루 기준을 그래프와 함께 비교할 수 있어요.' }
    }
    return { kind: 'none' }
  }

  if (period === 'day' || period === 'week') {
    const multiplier = period === 'week' ? 7 : 1
    const points: { index: number; value: number; weightKg?: number; capped?: boolean }[] = []
    let sawNoWeight = false
    buckets.forEach((bucket, index) => {
      if (bucket.startMs > nowMs) return
      const sampleDate = new Date(Math.min(bucket.endMs - 1, nowMs))
      const info = dailyRefForDate(sampleDate, now, birth, list)
      if (info.status === 'ok' && info.dailyMl) {
        points.push({ index, value: info.dailyMl * multiplier, weightKg: info.weightKg, capped: info.capped })
      } else if (info.status === 'no_weight') {
        sawNoWeight = true
      }
    })
    if (points.length > 0) {
      const latest = points[points.length - 1]
      const unitLabel = period === 'week' ? '주' : '일'
      return {
        kind: 'line',
        points: points.map(({ index, value }) => ({ index, value })),
        latestValue: latest.value,
        label: `AAP ${period === 'week' ? '주간' : '하루'} 참고 약 ${latest.value} mL/${unitLabel}`,
        detail: `체중 ${latest.weightKg}kg 기준${latest.capped ? ' · 일 960mL 통상 상한 적용' : ''} (분유 단독 참고치).`,
      }
    }
    if (sawNoWeight) {
      return { kind: 'hint', text: '체중을 기록하면 그래프에 AAP 참고 기준선이 함께 표시돼요.' }
    }
  }

  return { kind: 'none' }
}

export interface DayBottleBreakdown {
  totalMl: number
  formulaMl: number
  pumpedMl: number
  sessionCount: number
  measuredSessions: number
  missingSessions: number
  perFeedAvgMl: number | null
  breastCount: number
  breastMin: number
  isMixed: boolean
}

/** Summarizes total consumed bottle intake (formula + fed pumped milk) and direct feeds for a local day. */
export function summarizeDayBottles(entries: readonly CareEntry[], selectedDay: Date, now: Date): DayBottleBreakdown {
  const dayStart = startOfLocalDay(selectedDay)
  const dayStartMs = dayStart.getTime()
  const dayEndMs = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() + 1).getTime()
  const cutoff = Math.min(dayEndMs, now.getTime() + 1)
  const dayFeeds = entries.filter(entry => {
    if (entry.kind !== 'feeding') return false
    const ms = Date.parse(entry.time)
    return Number.isFinite(ms) && ms >= dayStartMs && ms < cutoff
  })
  const bottles = dayFeeds.filter(entry => entry.kind === 'feeding' && (entry.method === 'formula' || entry.method === 'pumped'))
  const sessions = groupBottleSessions(bottles)
  let formulaMl = 0, pumpedMl = 0, measuredTotal = 0, measuredSessions = 0, missingSessions = 0, pumpedCount = 0
  for (const entry of bottles) {
    if (entry.kind !== 'feeding') continue
    if (entry.method === 'pumped') pumpedCount += 1
    if (isMeasuredAmount(entry.amountMl)) {
      if (entry.method === 'formula') formulaMl += entry.amountMl
      else pumpedMl += entry.amountMl
    }
  }
  for (const session of sessions) {
    if (session.entries.every(entry => entry.kind === 'feeding' && isMeasuredAmount(entry.amountMl))) {
      measuredSessions += 1
      measuredTotal += session.entries.reduce((sum, entry) => sum + (entry.kind === 'feeding' ? entry.amountMl! : 0), 0)
    } else {
      missingSessions += 1
    }
  }
  const breasts = dayFeeds.filter(entry => entry.kind === 'feeding' && entry.method !== 'formula' && entry.method !== 'pumped')
  const breastMin = breasts.reduce((sum, entry) => sum + (entry.kind === 'feeding' ? feedingDurationMin(entry) ?? 0 : 0), 0)
  return {
    totalMl: round1(formulaMl + pumpedMl),
    formulaMl: round1(formulaMl),
    pumpedMl: round1(pumpedMl),
    sessionCount: sessions.length,
    measuredSessions,
    missingSessions,
    perFeedAvgMl: measuredSessions > 0 ? round1(measuredTotal / measuredSessions) : null,
    breastCount: breasts.length,
    breastMin: round1(breastMin),
    isMixed: pumpedCount > 0 || breasts.length > 0,
  }
}
