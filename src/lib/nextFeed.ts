import { round1 } from './analytics'
import { groupBottleSessions } from './bottleSessions'
import type { CareEntry } from './care'
import { summarizeDayBottles } from './careTrend'
import {
  AAP_FIRST_WEEK_MAX_ML, AAP_FIRST_WEEK_MIN_ML, AAP_USUAL_UPPER_ML,
  addCalendarMonths, computeRawAapDailyMl, isValidFormulaRef,
} from './formula'
import { daysBetween, todayISO, validDate } from './leaps'
import type { Profile } from './merge'
import { LEGACY_WEIGHT_ID, localStartOfDayISO, selectWeightForDay, type WeightRecord } from './weights'

export interface NextFeedingInput {
  entries: readonly CareEntry[]
  now: Date
  profile?: Profile | null
  weights?: readonly WeightRecord[]
}

export type NextFeedingStatus = 'upcoming' | 'due_soon' | 'overdue'

export interface FeedingIntervalReference {
  minMin: number
  midMin: number
  maxMin: number
  hardMaxMin: number
  rangeLabel: string
}

interface PerFeedReference {
  perFeedMin: number
  perFeedMax: number
  expectedPerFeedMl: number
}

export type FeedingVolumeReference = PerFeedReference & (
  | { kind: 'first_week' }
  | { kind: 'weight_based'; dailyRefMl: number; capped: boolean }
)

export interface NextFeedingForecast {
  status: NextFeedingStatus
  ageDays: number | null
  aap: FeedingIntervalReference
  volumeRef: FeedingVolumeReference | null
  recentGapMin: number | null
  lastFeedMs: number
  lastFeedMl: number | null
  lastFeedSummary: string
  todayBottleMl: number
  todayBreastCount: number
  intervalMin: number
  targetMs: number
  windowStartMs: number
  windowEndMs: number
  diffMin: number
  timeLabel: string
  windowLabel: string
  headline: string
  badge: string
  basis: string
}

const MINUTE_MS = 60_000
const DAY_MS = 86_400_000

function intervalReference(ageDays: number | null): FeedingIntervalReference {
  if (ageDays === null || ageDays < 30) return { minMin: 120, midMin: 150, maxMin: 180, rangeLabel: '2~3시간', hardMaxMin: 210 }
  if (ageDays < 90) return { minMin: 150, midMin: 180, maxMin: 210, rangeLabel: '2.5~3.5시간', hardMaxMin: 230 }
  if (ageDays < 180) return { minMin: 180, midMin: 210, maxMin: 240, rangeLabel: '3~4시간', hardMaxMin: 260 }
  return { minMin: 210, midMin: 240, maxMin: 270, rangeLabel: '3.5~4.5시간', hardMaxMin: 290 }
}

function volumeReference(
  { now, profile, weights = [] }: NextFeedingInput,
  birth: string | null,
  today: string,
  ageDays: number | null,
): FeedingVolumeReference | null {
  if (ageDays !== null && ageDays < 0) return null
  if (ageDays !== null && ageDays < 7) {
    return { kind: 'first_week', perFeedMin: AAP_FIRST_WEEK_MIN_ML, perFeedMax: AAP_FIRST_WEEK_MAX_ML, expectedPerFeedMl: 45 }
  }
  if (birth && today >= addCalendarMonths(birth, 6)) return null
  const legacy = profile?.formulaRef
  let { active } = selectWeightForDay(weights, now, now)
  if (!active && isValidFormulaRef(legacy)) {
    const legacyWeight = { id: LEGACY_WEIGHT_ID, entry: { weightKg: legacy.weightKg, time: localStartOfDayISO(legacy.measuredOn) } }
    active = selectWeightForDay([legacyWeight], now, now).active
  }
  if (!active) return null

  const raw = computeRawAapDailyMl(active.entry.weightKg)
  const capped = raw > AAP_USUAL_UPPER_ML
  const dailyRefMl = capped ? AAP_USUAL_UPPER_ML : Math.round(raw)
  const expectedFeeds = ageDays !== null && ageDays < 30 ? 8 : ageDays !== null && ageDays < 90 ? 7 : 6
  return {
    kind: 'weight_based', dailyRefMl, capped,
    perFeedMin: Math.round(dailyRefMl / 8),
    perFeedMax: Math.round(dailyRefMl / 6),
    expectedPerFeedMl: Math.round(dailyRefMl / expectedFeeds),
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function compactDuration(minutes: number): string {
  const rounded = Math.round(minutes)
  const hours = Math.floor(rounded / 60)
  const remainder = rounded % 60
  return hours ? `${hours}시간${remainder ? ` ${remainder}분` : ''}` : `${remainder}분`
}

function fmt(ms: number): string {
  return new Date(ms).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })
}

function positive(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

export function estimateNextFeeding(input: NextFeedingInput): NextFeedingForecast | null {
  const { entries, now, profile } = input
  const nowMs = now.getTime()
  const feeds = entries.filter((entry): entry is Extract<CareEntry, { kind: 'feeding' }> =>
    entry.kind === 'feeding' && Date.parse(entry.time) <= nowMs,
  )
  const sessions = groupBottleSessions(feeds)
  const lastSession = sessions.at(-1)
  if (!lastSession) return null
  const lastFeedMs = Date.parse(lastSession.time)
  const cutoff = nowMs - DAY_MS
  if (lastFeedMs < cutoff) return null

  const today = todayISO(now)
  const birth = profile?.birth && validDate(profile.birth) ? profile.birth : null
  const ageDays = birth ? daysBetween(birth, today) : null
  const aap = intervalReference(ageDays)
  const volumeRef = volumeReference(input, birth, today, ageDays)
  const times = sessions.map(session => Date.parse(session.time)).filter(ms => ms >= cutoff)
  const gaps = times.slice(1).map((ms, i) => (ms - times[i]) / MINUTE_MS)
    .filter(gap => gap >= 45 && gap <= 360).slice(-4)
  const recentGapMin = gaps.length ? gaps.reduce((total, gap) => total + gap, 0) / gaps.length : null
  const baseMin = clamp(
    recentGapMin === null ? aap.midMin : Math.round((aap.midMin + recentGapMin) / 2),
    aap.minMin - 15, aap.maxMin + 15,
  )

  const measured = lastSession.entries.filter(entry => entry.method === 'formula' || entry.method === 'pumped')
    .map(entry => entry.amountMl).filter(positive)
  const lastFeedMl = measured.length ? measured.reduce((total, amount) => total + amount, 0) : null
  const breast = lastSession.entries.find(entry => entry.method !== 'formula' && entry.method !== 'pumped')
  const delta = lastFeedMl !== null && volumeRef?.expectedPerFeedMl
    ? Math.round(clamp((lastFeedMl / volumeRef.expectedPerFeedMl - 1) * 45, -30, 25))
    : breast ? -10 : 0
  const intervalMin = clamp(Math.round((baseMin + delta) / 5) * 5, Math.max(90, aap.minMin - 30), aap.hardMaxMin)
  const targetMs = lastFeedMs + intervalMin * MINUTE_MS
  const windowStartMs = Math.max(lastFeedMs + 60 * MINUTE_MS, targetMs - 15 * MINUTE_MS)
  const windowEndMs = targetMs + 15 * MINUTE_MS
  const diffMin = Math.round((targetMs - nowMs) / MINUTE_MS)
  const status = diffMin > 15 ? 'upcoming' : diffMin >= -15 ? 'due_soon' : 'overdue'
  const { totalMl: todayBottleMl, breastCount: todayBreastCount } = summarizeDayBottles(entries, now, now)
  const lastFeedSummary = lastFeedMl !== null ? `${round1(lastFeedMl)}mL`
    : breast ? positive(breast.durationMin) ? `직수 ${breast.durationMin}분` : '직수' : '수유'

  const heading = status === 'upcoming' ? '다음 수유 참고' : '지금쯤 수유 참고'
  const headline = volumeRef ? `${heading} · 약 ${volumeRef.perFeedMin}–${volumeRef.perFeedMax}mL` : heading
  const badge = status === 'upcoming' ? `약 ${compactDuration(diffMin)} 후`
    : status === 'due_soon' ? diffMin > 0 ? `약 ${diffMin}분 후` : '지금쯤'
    : `참고 +${compactDuration(Math.abs(diffMin))}`
  const reference = volumeRef?.kind === 'weight_based'
    ? `AAP 하루 약 ${volumeRef.dailyRefMl}mL 중 ${todayBottleMl}mL${todayBreastCount ? `·직수 ${todayBreastCount}회` : ''}`
    : `AAP ${volumeRef?.kind === 'first_week' ? '첫 주 ' : ''}${aap.rangeLabel}`
  const rhythm = recentGapMin === null ? '' : ` · 평균 ${compactDuration(recentGapMin)} 텀`

  return {
    status, ageDays, aap, volumeRef, recentGapMin, lastFeedMs, lastFeedMl, lastFeedSummary,
    todayBottleMl, todayBreastCount, intervalMin, targetMs, windowStartMs, windowEndMs, diffMin,
    timeLabel: `${todayISO(new Date(targetMs)) !== today ? '내일 ' : ''}${fmt(targetMs)}`,
    windowLabel: `${fmt(windowStartMs)}~${fmt(windowEndMs)}`,
    headline, badge, basis: `${reference} · 직전 ${lastFeedSummary}${rhythm}`,
  }
}
