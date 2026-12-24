import { round1, startOfLocalDay, toLocalDateInputValue } from './analytics'
import type { CareEntry } from './care'
import { daysBetween, validDate } from './leaps'
import type { Profile } from './merge'
import {
  formatWeightDate,
  LB_TO_KG,
  LEGACY_WEIGHT_ID,
  localStartOfDayISO,
  MAX_WEIGHT_KG,
  MIN_WEIGHT_KG,
  selectWeightForDay,
  type WeightRecord,
  type WeightUnit,
} from './weights'

export const AAP_FORMULA_SOURCE_URL =
  'https://www.healthychildren.org/English/ages-stages/baby/formula-feeding/Pages/amount-and-schedule-of-formula-feedings.aspx'

export const AAP_ML_PER_453G = 75
export const AAP_GRAMS_UNIT = 453
export const AAP_USUAL_UPPER_ML = 960
export const AAP_FIRST_WEEK_MIN_ML = 30
export const AAP_FIRST_WEEK_MAX_ML = 60
export { LB_TO_KG, MIN_WEIGHT_KG, MAX_WEIGHT_KG, type WeightUnit }

export interface FormulaRef {
  weightKg: number
  eligible: boolean
  measuredOn: string
}

export interface RecordedFormulaFeed {
  timeMs: number
  timeLabel: string
  amountMl: number | null
}

export type FormulaIntakeStatus = 'empty' | 'missing' | 'partial' | 'ok'

export interface DayFormulaSummary {
  selectedDate: string
  formulaCount: number
  measuredFormulaCount: number
  missingFormulaCount: number
  formulaMl: number
  intakeStatus: FormulaIntakeStatus
  formulaFeeds: RecordedFormulaFeed[]
  nonFormulaCount: number
  pumpedCount: number
  breastCount: number
  mixedDetected: boolean
}

export type FormulaComparisonMode =
  | 'before_birth'
  | 'first_week'
  | 'over_six_months'
  | 'mixed_detected'
  | 'unconfigured'
  | 'ineligible'
  | 'earlier_than_measured'
  | 'eligible_daily'

export interface FormulaComparisonResult {
  mode: FormulaComparisonMode
  day: DayFormulaSummary
  ageDays: number | null
  ref: FormulaRef | null
  activeWeight: WeightRecord | null
  earliestWeight: WeightRecord | null
  eligible: boolean
  rawDailyAverageMl: number | null
  referenceMl: number | null
  exceedsUpperRef: boolean
}

/** Returns explicit AAP formula eligibility, using legacy formulaRef as fallback default when unset. */
export function getFormulaEligibility(profile?: Profile | null): boolean {
  if (profile?.formulaEligible !== undefined) return profile.formulaEligible
  if (isValidFormulaRef(profile?.formulaRef)) return profile.formulaRef.eligible
  return false
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

/** Validates a FormulaRef payload from local input or synced state. */
export function isValidFormulaRef(value: unknown): value is FormulaRef {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (!keys.every((k) => k === 'weightKg' || k === 'eligible' || k === 'measuredOn')) return false
  return (
    typeof record.weightKg === 'number' &&
    Number.isFinite(record.weightKg) &&
    record.weightKg >= MIN_WEIGHT_KG &&
    record.weightKg <= MAX_WEIGHT_KG &&
    typeof record.eligible === 'boolean' &&
    typeof record.measuredOn === 'string' &&
    validDate(record.measuredOn)
  )
}

/** Converts pounds to kilograms. */
export function lbToKg(lb: number): number {
  return lb * LB_TO_KG
}

/** Converts kilograms to pounds. */
export function kgToLb(kg: number): number {
  return kg / LB_TO_KG
}

/** Rounds weight in kilograms to 2 decimal places. */
export function roundKg(kg: number): number {
  return Math.round(kg * 100) / 100
}

/** Validates and normalizes user weight input in kg or lb to stored kg. */
export function parseWeightInput(raw: string, unit: WeightUnit): number | null {
  const parsed = Number(raw.trim())
  if (!Number.isFinite(parsed) || parsed <= 0) return null
  const kg = unit === 'lb' ? lbToKg(parsed) : parsed
  const normalized = roundKg(kg)
  if (normalized < MIN_WEIGHT_KG || normalized > MAX_WEIGHT_KG) return null
  return normalized
}

/** Returns AAP approximate daily formula average in mL (75 mL per 453 g). */
export function computeRawAapDailyMl(weightKg: number): number {
  return ((weightKg * 1000) / AAP_GRAMS_UNIT) * AAP_ML_PER_453G
}

/** Adds calendar months to a YYYY-MM-DD date, clamping to the target month's last day. */
export function addCalendarMonths(isoDate: string, months: number): string {
  const [yStr, mStr, dStr] = isoDate.split('-')
  const y = Number(yStr)
  const m0 = Number(mStr) - 1
  const d = Number(dStr)
  const totalMonths = y * 12 + m0 + months
  const targetY = Math.floor(totalMonths / 12)
  const targetM0 = ((totalMonths % 12) + 12) % 12
  const lastDay = new Date(Date.UTC(targetY, targetM0 + 1, 0)).getUTCDate()
  return `${targetY}-${pad2(targetM0 + 1)}-${pad2(Math.min(d, lastDay))}`
}

/** Summarizes selected-day recorded formula intake, excluding pumped, breast, and future entries. */
export function summarizeDayFormula(
  entries: readonly CareEntry[],
  selectedDay: Date,
  now: Date
): DayFormulaSummary {
  const dayStart = startOfLocalDay(selectedDay)
  const dayStartMs = dayStart.getTime()
  const dayEndMs = new Date(
    dayStart.getFullYear(),
    dayStart.getMonth(),
    dayStart.getDate() + 1,
    0,
    0,
    0,
    0
  ).getTime()
  const nowMs = now.getTime()
  const selectedDate = toLocalDateInputValue(dayStart)

  let formulaCount = 0
  let measuredFormulaCount = 0
  let missingFormulaCount = 0
  let formulaMl = 0
  let pumpedCount = 0
  let breastCount = 0
  const formulaFeeds: RecordedFormulaFeed[] = []

  for (const entry of entries) {
    if (entry.kind !== 'feeding') continue
    const ms = Date.parse(entry.time)
    if (!Number.isFinite(ms) || ms < dayStartMs || ms >= dayEndMs || ms > nowMs) continue

    if (entry.method === 'formula') {
      formulaCount += 1
      const hasAmount = typeof entry.amountMl === 'number' && Number.isFinite(entry.amountMl) && entry.amountMl > 0
      if (hasAmount) {
        formulaMl += entry.amountMl!
        measuredFormulaCount += 1
      } else {
        missingFormulaCount += 1
      }
      const dt = new Date(ms)
      formulaFeeds.push({
        timeMs: ms,
        timeLabel: `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`,
        amountMl: hasAmount ? round1(entry.amountMl!) : null,
      })
      continue
    }

    if (entry.method === 'pumped') pumpedCount += 1
    else breastCount += 1
  }

  formulaFeeds.sort((a, b) => a.timeMs - b.timeMs)

  const nonFormulaCount = pumpedCount + breastCount
  const intakeStatus: FormulaIntakeStatus =
    formulaCount === 0
      ? 'empty'
      : missingFormulaCount === 0
        ? 'ok'
        : measuredFormulaCount > 0
          ? 'partial'
          : 'missing'

  return {
    selectedDate,
    formulaCount,
    measuredFormulaCount,
    missingFormulaCount,
    formulaMl: round1(formulaMl),
    intakeStatus,
    formulaFeeds,
    nonFormulaCount,
    pumpedCount,
    breastCount,
    mixedDetected: nonFormulaCount > 0,
  }
}

/** Evaluates AAP daily formula comparison mode, exclusions, and reference values for a local day. */
export function buildFormulaComparison({
  entries,
  selectedDay,
  now,
  profile,
  weights,
}: {
  entries: readonly CareEntry[]
  selectedDay: Date
  now: Date
  profile?: Profile | null
  weights?: readonly WeightRecord[]
}): FormulaComparisonResult {
  const day = summarizeDayFormula(entries, selectedDay, now)
  const birth = profile?.birth && validDate(profile.birth) ? profile.birth : null
  const ageDays = birth ? daysBetween(birth, day.selectedDate) : null
  const legacyRef = isValidFormulaRef(profile?.formulaRef) ? profile.formulaRef : null
  const effectiveWeights: readonly WeightRecord[] =
    weights !== undefined
      ? weights
      : legacyRef
        ? [
            {
              id: LEGACY_WEIGHT_ID,
              entry: {
                weightKg: legacyRef.weightKg,
                time: localStartOfDayISO(legacyRef.measuredOn),
              },
            },
          ]
        : []

  const eligible = getFormulaEligibility(profile)
  const { active: activeWeight, earliest: earliestWeight, hasAnyNonFuture } = selectWeightForDay(
    effectiveWeights,
    selectedDay,
    now
  )
  const effectiveRefSource = activeWeight ?? earliestWeight
  const ref: FormulaRef | null = effectiveRefSource
    ? {
        weightKg: effectiveRefSource.entry.weightKg,
        eligible,
        measuredOn: formatWeightDate(effectiveRefSource.entry.time),
      }
    : legacyRef && weights === undefined
      ? legacyRef
      : null

  const base = {
    day,
    ageDays,
    ref,
    activeWeight,
    earliestWeight,
    eligible,
    rawDailyAverageMl: null as number | null,
    referenceMl: null as number | null,
    exceedsUpperRef: false,
  }

  if (ageDays !== null && ageDays < 0) {
    return { ...base, mode: 'before_birth' }
  }
  if (ageDays !== null && ageDays < 7) {
    return { ...base, mode: 'first_week' }
  }
  if (birth && day.selectedDate >= addCalendarMonths(birth, 6)) {
    return { ...base, mode: 'over_six_months' }
  }
  if (day.mixedDetected) {
    return { ...base, mode: 'mixed_detected' }
  }
  if (!hasAnyNonFuture) {
    return { ...base, mode: 'unconfigured' }
  }
  if (!eligible) {
    return { ...base, mode: 'ineligible' }
  }
  if (!activeWeight) {
    return { ...base, mode: 'earlier_than_measured' }
  }

  const rawDailyAverageMl = computeRawAapDailyMl(activeWeight.entry.weightKg)
  const exceedsUpperRef = rawDailyAverageMl > AAP_USUAL_UPPER_ML
  const referenceMl = exceedsUpperRef ? AAP_USUAL_UPPER_ML : Math.round(rawDailyAverageMl)

  return {
    ...base,
    mode: 'eligible_daily',
    rawDailyAverageMl: round1(rawDailyAverageMl),
    referenceMl,
    exceedsUpperRef,
  }
}
