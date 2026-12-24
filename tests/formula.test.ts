import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  AAP_USUAL_UPPER_ML,
  addCalendarMonths,
  buildFormulaComparison,
  computeRawAapDailyMl,
  getFormulaEligibility,
  isValidFormulaRef,
  parseWeightInput,
  summarizeDayFormula,
  type FormulaRef,
} from '../src/lib/formula'
import { summarizeCare, type CareEntry } from '../src/lib/care'
import { buildBabyContext } from '../src/lib/context'
import { phase } from '../src/lib/leaps'
import {
  applyFormulaEligibility,
  applyFormulaRef,
  deleteWeightEntry,
  emptyProfile,
  emptyState,
  isAppState,
  liveEntries,
  maxStamp,
  mergeAppState,
  migrateLegacyWeights,
  nextStamp,
  replaceState,
  saveWeightEntry,
  type AppState,
  type Profile,
} from '../src/lib/merge'
import {
  isValidWeightEntry,
  LEGACY_WEIGHT_ID,
  selectWeightForDay,
  sortWeightsNewestFirst,
  type WeightRecord,
} from '../src/lib/weights'

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

function localISO(y: number, m: number, d: number, hh = 0, mm = 0, ss = 0): string {
  const dt = new Date(y, m - 1, d, hh, mm, ss, 0)
  const offMin = -dt.getTimezoneOffset()
  const sign = offMin >= 0 ? '+' : '-'
  const absMin = Math.abs(offMin)
  const oh = pad2(Math.floor(absMin / 60))
  const om = pad2(absMin % 60)
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}T${pad2(dt.getHours())}:${pad2(dt.getMinutes())}:${pad2(dt.getSeconds())}${sign}${oh}:${om}`
}

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    ...emptyProfile,
    name: '하늘',
    due: '2026-10-15',
    birth: '2026-10-10',
    birthTime: '09:30',
    timeZone: 'Asia/Seoul',
    ...overrides,
  }
}

describe('formula AAP math and weight conversions', () => {
  it('computes AAP daily average as 75 mL per 453 g and caps reference at 960 mL when exceeded', () => {
    assert.equal(Math.round(computeRawAapDailyMl(4.53)), 750)
    assert.equal(Math.round(computeRawAapDailyMl(3.624)), 600)

    const now = new Date(2026, 11, 13, 18, 0, 0, 0)
    const underCap = buildFormulaComparison({
      entries: [{ kind: 'feeding', time: localISO(2026, 12, 13, 8, 0), method: 'formula', amountMl: 500 }],
      selectedDay: now,
      now,
      profile: makeProfile({
        formulaRef: { weightKg: 4.53, eligible: true, measuredOn: '2026-12-13' },
      }),
    })
    assert.equal(underCap.mode, 'eligible_daily')
    assert.equal(underCap.exceedsUpperRef, false)
    assert.equal(underCap.referenceMl, 750)

    const boundaryUnder = buildFormulaComparison({
      entries: [],
      selectedDay: now,
      now,
      profile: makeProfile({
        formulaRef: { weightKg: 5.79, eligible: true, measuredOn: '2026-12-13' },
      }),
    })
    assert.equal(boundaryUnder.exceedsUpperRef, false)
    assert.equal(boundaryUnder.referenceMl, 959)

    const overCap = buildFormulaComparison({
      entries: [{ kind: 'feeding', time: localISO(2026, 12, 13, 9, 0), method: 'formula', amountMl: 800 }],
      selectedDay: now,
      now,
      profile: makeProfile({
        formulaRef: { weightKg: 6.5, eligible: true, measuredOn: '2026-12-13' },
      }),
    })
    assert.equal(overCap.mode, 'eligible_daily')
    assert.equal(overCap.exceedsUpperRef, true)
    assert.equal(overCap.referenceMl, AAP_USUAL_UPPER_ML)
    assert.ok((overCap.rawDailyAverageMl ?? 0) > AAP_USUAL_UPPER_ML)
  })

  it('validates and converts kg and lb weight inputs', () => {
    assert.equal(parseWeightInput('4.53', 'kg'), 4.53)
    assert.equal(parseWeightInput('10', 'lb'), 4.54)
    assert.equal(parseWeightInput('0.5', 'kg'), 0.5)
    assert.equal(parseWeightInput('30', 'kg'), 30)
    assert.equal(parseWeightInput('0.49', 'kg'), null)
    assert.equal(parseWeightInput('30.1', 'kg'), null)
    assert.equal(parseWeightInput('1.0', 'lb'), null) // 0.45 kg < 0.5 kg
    assert.equal(parseWeightInput('-3', 'kg'), null)
    assert.equal(parseWeightInput('abc', 'kg'), null)
  })

  it('adds calendar months with month-end clamping', () => {
    assert.equal(addCalendarMonths('2026-06-13', 6), '2026-12-13')
    assert.equal(addCalendarMonths('2026-08-31', 6), '2027-02-28')
    assert.equal(addCalendarMonths('2023-08-31', 6), '2024-02-29')
  })
})

describe('formula day filtering, missing markers, and exclusions', () => {
  it('sums selected-day recorded formula only, excludes pumped/breast and future entries, and marks missing ml', () => {
    const now = new Date(2026, 11, 13, 15, 0, 0, 0)
    const entries: CareEntry[] = [
      // Previous day -> excluded
      { kind: 'feeding', time: localISO(2026, 12, 12, 23, 50), method: 'formula', amountMl: 120 },
      // Today formula with ml -> included
      { kind: 'feeding', time: localISO(2026, 12, 13, 8, 30), method: 'formula', amountMl: 110 },
      // Today formula without ml -> missing marker
      { kind: 'feeding', time: localISO(2026, 12, 13, 11, 15), method: 'formula' },
      // Today pumped & breast -> excluded from formula total
      { kind: 'feeding', time: localISO(2026, 12, 13, 13, 0), method: 'pumped', amountMl: 90 },
      { kind: 'feeding', time: localISO(2026, 12, 13, 14, 0), method: 'breast_left', durationMin: 15 },
      // Future formula today -> excluded
      { kind: 'feeding', time: localISO(2026, 12, 13, 17, 0), method: 'formula', amountMl: 140 },
    ]

    const day = summarizeDayFormula(entries, now, now)
    assert.equal(day.formulaCount, 2)
    assert.equal(day.measuredFormulaCount, 1)
    assert.equal(day.missingFormulaCount, 1)
    assert.equal(day.formulaMl, 110)
    assert.equal(day.intakeStatus, 'partial')
    assert.equal(day.mixedDetected, true)

    const emptyDay = summarizeDayFormula([], now, now)
    assert.equal(emptyDay.intakeStatus, 'empty')
    assert.equal(emptyDay.formulaCount, 0)

    const missingOnlyDay = summarizeDayFormula(
      [{ kind: 'feeding', time: localISO(2026, 12, 13, 9, 0), method: 'formula' }],
      now,
      now
    )
    assert.equal(missingOnlyDay.intakeStatus, 'missing')
    assert.equal(missingOnlyDay.missingFormulaCount, 1)
  })

  it('withholds daily goal when mixed feeding is detected on the day, while ignoring future non-formula entries', () => {
    const now = new Date(2026, 11, 13, 12, 0, 0, 0)
    const profile = makeProfile({
      formulaRef: { weightKg: 4.53, eligible: true, measuredOn: '2026-12-10' },
    })

    const mixedRes = buildFormulaComparison({
      entries: [
        { kind: 'feeding', time: localISO(2026, 12, 13, 8, 0), method: 'formula', amountMl: 120 },
        { kind: 'feeding', time: localISO(2026, 12, 13, 10, 0), method: 'pumped', amountMl: 80 },
      ],
      selectedDay: now,
      now,
      profile,
    })
    assert.equal(mixedRes.mode, 'mixed_detected')
    assert.equal(mixedRes.referenceMl, null)
    assert.equal(mixedRes.day.formulaMl, 120)

    const futureOnlyNonFormula = buildFormulaComparison({
      entries: [
        { kind: 'feeding', time: localISO(2026, 12, 13, 8, 0), method: 'formula', amountMl: 120 },
        { kind: 'feeding', time: localISO(2026, 12, 13, 18, 0), method: 'breast_both', durationMin: 10 },
      ],
      selectedDay: now,
      now,
      profile,
    })
    assert.equal(futureOnlyNonFormula.mode, 'eligible_daily')
    assert.equal(futureOnlyNonFormula.referenceMl, 750)
  })

  it('never infers eligibility and withholds daily goal on earlier days than measuredOn', () => {
    const now = new Date(2026, 11, 13, 12, 0, 0, 0)

    const unconfigured = buildFormulaComparison({
      entries: [{ kind: 'feeding', time: localISO(2026, 12, 13, 9, 0), method: 'formula', amountMl: 150 }],
      selectedDay: now,
      now,
      profile: makeProfile({ birth: '2026-10-10' }),
    })
    assert.equal(unconfigured.mode, 'unconfigured')
    assert.equal(unconfigured.referenceMl, null)

    const ineligible = buildFormulaComparison({
      entries: [{ kind: 'feeding', time: localISO(2026, 12, 13, 9, 0), method: 'formula', amountMl: 150 }],
      selectedDay: now,
      now,
      profile: makeProfile({
        formulaRef: { weightKg: 4.53, eligible: false, measuredOn: '2026-12-13' },
      }),
    })
    assert.equal(ineligible.mode, 'ineligible')
    assert.equal(ineligible.referenceMl, null)

    const yesterday = new Date(2026, 11, 12, 0, 0, 0, 0)
    const earlierDay = buildFormulaComparison({
      entries: [{ kind: 'feeding', time: localISO(2026, 12, 12, 9, 0), method: 'formula', amountMl: 130 }],
      selectedDay: yesterday,
      now,
      profile: makeProfile({
        formulaRef: { weightKg: 4.53, eligible: true, measuredOn: '2026-12-13' },
      }),
    })
    assert.equal(earlierDay.mode, 'earlier_than_measured')
    assert.equal(earlierDay.referenceMl, null)
    assert.equal(earlierDay.day.formulaMl, 130)
  })

  it('enforces birth-date exclusions for before_birth, first 7 days (per-feed), and >=6 months', () => {
    const ref: FormulaRef = { weightKg: 4.53, eligible: true, measuredOn: '2026-12-01' }

    // Birth = 2026-12-07 -> days 0..6 are Dec 7..Dec 13; Dec 14 is day 7
    const birthProfile = makeProfile({ birth: '2026-12-07', formulaRef: ref })

    const beforeBirth = buildFormulaComparison({
      entries: [],
      selectedDay: new Date(2026, 11, 6, 12, 0),
      now: new Date(2026, 11, 14, 12, 0),
      profile: birthProfile,
    })
    assert.equal(beforeBirth.mode, 'before_birth')
    assert.equal(beforeBirth.referenceMl, null)

    const day6 = new Date(2026, 11, 13, 18, 0) // 2026-12-13 = day 6 (within first 7 days)
    const firstWeek = buildFormulaComparison({
      entries: [
        { kind: 'feeding', time: localISO(2026, 12, 13, 11, 30), method: 'formula' },
        { kind: 'feeding', time: localISO(2026, 12, 13, 8, 15), method: 'formula', amountMl: 45 },
      ],
      selectedDay: day6,
      now: day6,
      profile: birthProfile,
    })
    assert.equal(firstWeek.mode, 'first_week')
    assert.equal(firstWeek.referenceMl, null)
    assert.equal(firstWeek.day.formulaFeeds.length, 2)
    assert.equal(firstWeek.day.formulaFeeds[0].amountMl, 45)
    assert.equal(firstWeek.day.formulaFeeds[1].amountMl, null)

    const day7 = new Date(2026, 11, 14, 18, 0) // 2026-12-14 = day 7 (past first 7 days)
    const afterFirstWeek = buildFormulaComparison({
      entries: [],
      selectedDay: day7,
      now: day7,
      profile: birthProfile,
    })
    assert.equal(afterFirstWeek.mode, 'eligible_daily')
    assert.equal(afterFirstWeek.referenceMl, 750)

    // 6 months exclusion: birth 2026-06-13 -> 6 months on 2026-12-13
    const sixMonthProfile = makeProfile({ birth: '2026-06-13', formulaRef: ref })
    const justUnder6m = buildFormulaComparison({
      entries: [],
      selectedDay: new Date(2026, 11, 12, 12, 0),
      now: new Date(2026, 11, 13, 12, 0),
      profile: sixMonthProfile,
    })
    assert.equal(justUnder6m.mode, 'eligible_daily')

    const at6m = buildFormulaComparison({
      entries: [{ kind: 'feeding', time: localISO(2026, 12, 13, 9, 0), method: 'formula', amountMl: 200 }],
      selectedDay: new Date(2026, 11, 13, 12, 0),
      now: new Date(2026, 11, 13, 12, 0),
      profile: sixMonthProfile,
    })
    assert.equal(at6m.mode, 'over_six_months')
    assert.equal(at6m.referenceMl, null)
    assert.equal(at6m.day.formulaMl, 200)
  })
})

describe('formula profile settings validation and sync', () => {
  it('validates FormulaRef payloads and AppState integrity', () => {
    assert.equal(isValidFormulaRef({ weightKg: 4.5, eligible: true, measuredOn: '2026-12-13' }), true)
    assert.equal(isValidFormulaRef({ weightKg: 0, eligible: true, measuredOn: '2026-12-13' }), false)
    assert.equal(isValidFormulaRef({ weightKg: 31, eligible: true, measuredOn: '2026-12-13' }), false)
    assert.equal(isValidFormulaRef({ weightKg: Number.NaN, eligible: true, measuredOn: '2026-12-13' }), false)
    assert.equal(isValidFormulaRef({ weightKg: 4.5, eligible: 'yes', measuredOn: '2026-12-13' }), false)
    assert.equal(isValidFormulaRef({ weightKg: 4.5, eligible: false, measuredOn: '2026-02-30' }), false)
    assert.equal(
      isValidFormulaRef({ weightKg: 4.5, eligible: true, measuredOn: '2026-12-13', extra: 1 }),
      false
    )

    const validState: AppState = {
      ...emptyState(),
      profile: {
        at: 1000,
        value: makeProfile({ formulaRef: { weightKg: 5.1, eligible: true, measuredOn: '2026-12-13' } }),
      },
    }
    assert.equal(isAppState(validState), true)

    const invalidState = {
      ...validState,
      profile: {
        at: 1000,
        value: makeProfile({ formulaRef: { weightKg: -2, eligible: true, measuredOn: '2026-12-13' } }),
      },
    }
    assert.equal(isAppState(invalidState), false)
  })

  it('updates and removes formulaRef via nextStamp while preserving all profile fields and syncing via mergeAppState', () => {
    const initialProfile = makeProfile({
      name: '보리',
      due: '2026-11-01',
      birth: '2026-10-28',
      birthTime: '04:15',
      timeZone: 'Asia/Seoul',
    })
    const stateA: AppState = {
      ...emptyState(),
      profile: { at: 5000, value: initialProfile },
    }
    const stateB: AppState = structuredClone(stateA)

    const nextRef: FormulaRef = { weightKg: 4.82, eligible: true, measuredOn: '2026-12-13' }
    const updatedA = applyFormulaRef(stateA, nextRef)

    assert.ok(updatedA.profile.at > stateA.profile.at)
    assert.equal(updatedA.profile.value?.name, '보리')
    assert.equal(updatedA.profile.value?.due, '2026-11-01')
    assert.equal(updatedA.profile.value?.birth, '2026-10-28')
    assert.equal(updatedA.profile.value?.birthTime, '04:15')
    assert.equal(updatedA.profile.value?.timeZone, 'Asia/Seoul')
    assert.deepEqual(updatedA.profile.value?.formulaRef, nextRef)

    const mergedAfterSave = mergeAppState(stateB, updatedA)
    assert.deepEqual(mergedAfterSave.profile.value?.formulaRef, nextRef)
    assert.equal(mergedAfterSave.profile.value?.name, '보리')

    const removedA = applyFormulaRef(updatedA, null)
    assert.ok(removedA.profile.at > updatedA.profile.at)
    assert.equal(removedA.profile.value?.formulaRef, undefined)
    assert.equal(removedA.profile.value?.name, '보리')
    assert.equal(removedA.profile.value?.birth, '2026-10-28')

    const mergedAfterRemove = mergeAppState(mergedAfterSave, removedA)
    assert.equal(mergedAfterRemove.profile.value?.formulaRef, undefined)
    assert.equal(mergedAfterRemove.profile.value?.birthTime, '04:15')
  })
})

describe('dated weight history, selection, legacy migration, and sync', () => {
  it('validates weight entries, sorts multiple entries per day newest first, and stays independent of care counts', () => {
    assert.equal(isValidWeightEntry({ weightKg: 4.53, time: localISO(2026, 12, 13, 9, 0) }), true)
    assert.equal(
      isValidWeightEntry({ weightKg: 4.53, time: localISO(2026, 12, 13, 9, 0), note: '소아과' }),
      true
    )
    assert.equal(isValidWeightEntry({ weightKg: 0.4, time: localISO(2026, 12, 13, 9, 0) }), false)
    assert.equal(isValidWeightEntry({ weightKg: 31, time: localISO(2026, 12, 13, 9, 0) }), false)
    assert.equal(isValidWeightEntry({ weightKg: 4.5, time: '2026-02-30T10:00:00Z' }), false)
    assert.equal(
      isValidWeightEntry({ weightKg: 4.5, time: localISO(2026, 12, 13, 9, 0), extra: 1 }),
      false
    )

    const records: WeightRecord[] = [
      { id: 'w1', at: 100, entry: { weightKg: 4.2, time: localISO(2026, 12, 10, 8, 0) } },
      { id: 'w2', at: 200, entry: { weightKg: 4.4, time: localISO(2026, 12, 13, 9, 0) } },
      { id: 'w3', at: 300, entry: { weightKg: 4.53, time: localISO(2026, 12, 13, 16, 30), note: '목욕 전' } },
      { id: 'w4', at: 250, entry: { weightKg: 4.35, time: localISO(2026, 12, 13, 9, 0) } },
    ]
    const sorted = sortWeightsNewestFirst(records)
    assert.deepEqual(
      sorted.map((r) => r.id),
      ['w3', 'w4', 'w2', 'w1']
    )

    const careEntries: CareEntry[] = [
      { kind: 'feeding', time: localISO(2026, 12, 13, 10, 0), method: 'formula', amountMl: 120 },
      { kind: 'diaper', time: localISO(2026, 12, 13, 11, 0), diaperType: 'pee' },
    ]
    const careSummary = summarizeCare(careEntries, new Date(2026, 11, 13, 18, 0))
    assert.equal(careSummary.feedings, 1)
    assert.equal(careSummary.pee, 1)
    assert.equal(careSummary.poop, 0)
    assert.equal(careSummary.totalMl, 120)
  })

  it('selects latest weight on or before selected day end (today up to now) and handles edits and deletes', () => {
    const now = new Date(2026, 11, 13, 15, 0, 0, 0)
    const weights: WeightRecord[] = [
      { id: 'w1', at: 10, entry: { weightKg: 4.0, time: localISO(2026, 12, 10, 10, 0) } },
      { id: 'w2', at: 20, entry: { weightKg: 4.2, time: localISO(2026, 12, 12, 9, 0) } },
      { id: 'w3', at: 30, entry: { weightKg: 4.3, time: localISO(2026, 12, 12, 22, 0) } },
      { id: 'w4', at: 40, entry: { weightKg: 4.53, time: localISO(2026, 12, 13, 14, 0) } },
      // Future weight relative to `now` -> must be ignored
      { id: 'w5', at: 50, entry: { weightKg: 5.0, time: localISO(2026, 12, 13, 18, 0) } },
    ]

    const profile = makeProfile({ formulaEligible: true })

    // Today up to now -> picks w4 (4.53), ignores w5 (future)
    const todayRes = buildFormulaComparison({
      entries: [{ kind: 'feeding', time: localISO(2026, 12, 13, 9, 0), method: 'formula', amountMl: 200 }],
      selectedDay: now,
      now,
      profile,
      weights,
    })
    assert.equal(todayRes.mode, 'eligible_daily')
    assert.equal(todayRes.activeWeight?.id, 'w4')
    assert.equal(todayRes.referenceMl, 750)

    // Yesterday -> picks w3 (latest on Dec 12 before end of day)
    const dec12 = new Date(2026, 11, 12, 0, 0, 0, 0)
    const dec12Res = buildFormulaComparison({
      entries: [],
      selectedDay: dec12,
      now,
      profile,
      weights,
    })
    assert.equal(dec12Res.mode, 'eligible_daily')
    assert.equal(dec12Res.activeWeight?.id, 'w3')
    assert.equal(dec12Res.referenceMl, Math.round(computeRawAapDailyMl(4.3)))

    // Dec 11 -> no weight on Dec 11, so falls back to Dec 10 (w1)
    const dec11 = new Date(2026, 11, 11, 0, 0, 0, 0)
    const dec11Res = buildFormulaComparison({
      entries: [],
      selectedDay: dec11,
      now,
      profile,
      weights,
    })
    assert.equal(dec11Res.mode, 'eligible_daily')
    assert.equal(dec11Res.activeWeight?.id, 'w1')

    // Dec 9 -> earlier than earliest weight (w1 on Dec 10)
    const dec9 = new Date(2026, 11, 9, 0, 0, 0, 0)
    const dec9Res = buildFormulaComparison({
      entries: [],
      selectedDay: dec9,
      now,
      profile,
      weights,
    })
    assert.equal(dec9Res.mode, 'earlier_than_measured')
    assert.equal(dec9Res.activeWeight, null)
    assert.equal(dec9Res.earliestWeight?.id, 'w1')

    // Deleting w4 falls back to w3 on today; deleting all non-future weights yields unconfigured
    const afterDeleteLatest = buildFormulaComparison({
      entries: [],
      selectedDay: now,
      now,
      profile,
      weights: weights.filter((w) => w.id !== 'w4'),
    })
    assert.equal(afterDeleteLatest.activeWeight?.id, 'w3')

    const afterDeleteAll = buildFormulaComparison({
      entries: [],
      selectedDay: now,
      now,
      profile,
      weights: [],
    })
    assert.equal(afterDeleteAll.mode, 'unconfigured')
    assert.equal(afterDeleteAll.activeWeight, null)

    // Future-only weight does not count as configured
    const futureOnly = selectWeightForDay([weights[4]], now, now)
    assert.equal(futureOnly.hasAnyNonFuture, false)
    assert.equal(futureOnly.active, null)
  })

  it('keeps eligibility explicit and independent from weight entries', () => {
    const now = new Date(2026, 11, 13, 15, 0, 0, 0)
    const weight: WeightRecord = {
      id: 'w1',
      at: 100,
      entry: { weightKg: 4.53, time: localISO(2026, 12, 13, 10, 0) },
    }

    // Default unchecked profile must never be inferred as eligible
    const defaultProfile = makeProfile()
    assert.equal(getFormulaEligibility(defaultProfile), false)
    const resDefault = buildFormulaComparison({
      entries: [],
      selectedDay: now,
      now,
      profile: defaultProfile,
      weights: [weight],
    })
    assert.equal(resDefault.mode, 'ineligible')
    assert.equal(resDefault.referenceMl, null)

    // Toggling eligibility updates state independently without touching weights
    let state: AppState = {
      ...emptyState(),
      profile: { at: 100, value: defaultProfile },
    }
    state = saveWeightEntry(state, 'w1', weight.entry)
    state = applyFormulaEligibility(state, true)
    assert.equal(getFormulaEligibility(state.profile.value), true)
    assert.equal(liveEntries(state.weights ?? {}).length, 1)

    // Deleting the weight does not erase explicit eligibility
    state = deleteWeightEntry(state, 'w1')
    assert.equal(liveEntries(state.weights ?? {}).length, 0)
    assert.equal(getFormulaEligibility(state.profile.value), true)

    // Toggling eligibility off works with zero weights
    state = applyFormulaEligibility(state, false)
    assert.equal(getFormulaEligibility(state.profile.value), false)
  })

  it('migrates legacy profile.formulaRef deterministically once, prevents resurrection on delete/merge/backup, and syncs weights', () => {
    const legacyState: AppState = {
      profile: {
        at: 1000,
        value: makeProfile({
          formulaRef: { weightKg: 4.53, eligible: true, measuredOn: '2026-12-10' },
        }),
      },
      checks: {},
      care: {},
      diary: {},
      chat: {},
      chatCleared: 0,
    }
    assert.equal(isAppState(legacyState), true)

    // Deterministic first entry and idempotent migration (no duplicate)
    const migrated1 = migrateLegacyWeights(legacyState)
    const migrated2 = migrateLegacyWeights(migrated1)
    assert.deepEqual(migrated1, migrated2)
    const live1 = liveEntries(migrated1.weights ?? {})
    assert.equal(live1.length, 1)
    assert.equal(live1[0][0], LEGACY_WEIGHT_ID)
    assert.equal(live1[0][1].weightKg, 4.53)
    assert.equal(getFormulaEligibility(migrated1.profile.value), true)

    // Edit legacy weight and add a second entry -> nextStamp advances past weights
    const edited = saveWeightEntry(migrated1, LEGACY_WEIGHT_ID, {
      weightKg: 4.7,
      time: localISO(2026, 12, 10, 9, 0),
      note: '수정됨',
    })
    assert.ok(edited.weights![LEGACY_WEIGHT_ID].at > 1000)
    assert.equal(maxStamp(edited), edited.weights![LEGACY_WEIGHT_ID].at)

    const withSecond = saveWeightEntry(edited, 'w-second', {
      weightKg: 4.9,
      time: localISO(2026, 12, 13, 11, 0),
    })
    assert.equal(liveEntries(withSecond.weights ?? {}).length, 2)
    assert.ok(withSecond.weights!['w-second'].at > edited.weights![LEGACY_WEIGHT_ID].at)

    // Delete legacy entry -> tombstone survives merge with old unmigrated state and never resurfaces
    const deleted = deleteWeightEntry(withSecond, LEGACY_WEIGHT_ID)
    assert.equal(deleted.weights![LEGACY_WEIGHT_ID].value, null)
    assert.equal(deleted.profile.value?.formulaRef, undefined)
    assert.equal(getFormulaEligibility(deleted.profile.value), true)

    const afterReMigrate = migrateLegacyWeights(deleted)
    assert.equal(afterReMigrate.weights![LEGACY_WEIGHT_ID].value, null)
    assert.deepEqual(liveEntries(afterReMigrate.weights ?? {}).map(([id]) => id), ['w-second'])

    const mergedWithLegacy = mergeAppState(deleted, legacyState)
    assert.equal(mergedWithLegacy.weights![LEGACY_WEIGHT_ID].value, null)
    assert.deepEqual(liveEntries(mergedWithLegacy.weights ?? {}).map(([id]) => id), ['w-second'])
    assert.deepEqual(mergedWithLegacy, mergeAppState(legacyState, deleted))

    // JSON round-trip and replaceState backup handling
    const jsonRoundTrip = JSON.parse(JSON.stringify(mergedWithLegacy))
    assert.equal(isAppState(jsonRoundTrip), true)

    const replacedWithDeletedBackup = replaceState(migrated1, jsonRoundTrip)
    assert.equal(replacedWithDeletedBackup.weights![LEGACY_WEIGHT_ID].value, null)
    assert.deepEqual(liveEntries(replacedWithDeletedBackup.weights ?? {}).map(([id]) => id), ['w-second'])

    // Overwriting with an old unmigrated backup restores that backup's legacy weight
    const replacedWithOldBackup = replaceState(deleted, legacyState)
    assert.equal(replacedWithOldBackup.weights![LEGACY_WEIGHT_ID].value?.weightKg, 4.53)
    assert.equal(replacedWithOldBackup.weights!['w-second'].value, null)

    // Invalid weights fail isAppState validation
    assert.equal(
      isAppState({
        ...deleted,
        weights: { bad: { at: 1, value: { weightKg: 99, time: localISO(2026, 12, 13, 9, 0) } } },
      }),
      false
    )
    assert.ok(nextStamp(deleted) > maxStamp(deleted))
  })

  it('never sends weight measurements to AI baby context', () => {
    const now = new Date(2026, 11, 13, 15, 0, 0, 0)
    const state = saveWeightEntry(
      {
        ...emptyState(),
        profile: {
          at: 1000,
          value: makeProfile({
            formulaRef: { weightKg: 4.53, eligible: true, measuredOn: '2026-12-10' },
            formulaEligible: true,
          }),
        },
      },
      'w-ai-check',
      { weightKg: 4.87, time: localISO(2026, 12, 13, 12, 0), note: '비밀체중메모' }
    )
    const careSummary = summarizeCare([], now)
    const actual = phase(state.profile.value!.due, '2026-12-13')
    const ctx = buildBabyContext(state, now, '교정 8주', actual, careSummary)

    assert.equal(ctx.includes('4.87'), false)
    assert.equal(ctx.includes('4.53'), false)
    assert.equal(ctx.includes('비밀체중메모'), false)
    assert.equal(ctx.includes('몸무게'), false)
  })
})
