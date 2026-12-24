import assert from 'node:assert/strict'
import { it } from 'node:test'
import type { CareEntry } from '../src/lib/care'
import type { Profile } from '../src/lib/merge'
import { estimateNextFeeding, type NextFeedingInput } from '../src/lib/nextFeed'
import type { WeightRecord } from '../src/lib/weights'

type Feed = Extract<CareEntry, { kind: 'feeding' }>

const at = (hour: number, minute = 0, day = 20) => new Date(2026, 11, day, hour, minute)
const bottle = (time: Date, amountMl?: number, method: 'formula' | 'pumped' = 'formula'): Feed =>
  ({ kind: 'feeding', method, time: time.toISOString(), amountMl })
const profile: Profile = { name: '', photo: '', due: '', birth: '2026-12-05' }
const weight: WeightRecord = { id: 'current', entry: { time: at(7).toISOString(), weightKg: 4 } }

function forecast(input: NextFeedingInput) {
  const result = estimateNextFeeding(input)
  assert.ok(result)
  return result
}

it('uses active newborn weight and moves a small feed earlier than a full feed', () => {
  const input = { now: at(10, 15), profile, weights: [weight, { ...weight, entry: { time: at(12).toISOString(), weightKg: 8 } }] }
  const small = forecast({ ...input, entries: [bottle(at(10), 25)] })
  const full = forecast({ ...input, entries: [bottle(at(10), 110)] })
  assert.deepEqual(full.volumeRef, { kind: 'weight_based', dailyRefMl: 662, capped: false, perFeedMin: 83, perFeedMax: 110, expectedPerFeedMl: 83 })
  assert.equal(small.intervalMin, 120)
  assert.equal(full.intervalMin, 165)
  assert.equal(full.targetMs, +at(12, 45))
  assert.equal(full.windowStartMs, +at(12, 30))
  assert.equal(full.windowEndMs, +at(13))
  assert.equal(full.headline, '다음 수유 참고 · 약 83–110mL')
})

it('combines formula and fed pumped milk in the same minute and excludes invalid/future records', () => {
  const entries: Feed[] = [
    bottle(at(11), 200), bottle(at(10), 35, 'pumped'), bottle(at(7, 30), 70),
    { ...bottle(at(10), 48), time: new Date(+at(10) + 20_000).toISOString() },
    { ...bottle(at(10), 200), time: 'invalid' },
  ]
  const result = forecast({ entries, now: at(10, 15), profile, weights: [weight] })
  assert.equal(result.lastFeedMs, +at(10) + 20_000)
  assert.equal(result.lastFeedMl, 83)
  assert.equal(result.lastFeedSummary, '83mL')
  assert.equal(result.todayBottleMl, 153)
  assert.equal(result.recentGapMin, 150 + 1 / 3)
  assert.equal(result.intervalMin, 150)
  assert.match(result.basis, /662mL 중 153mL · 직전 83mL · 평균 2시간 30분 텀/)
})

it('nudges direct breastfeeding 10 minutes earlier and excludes its duration from mL', () => {
  const breast: Feed = { kind: 'feeding', method: 'breast_left', time: at(10).toISOString(), durationMin: 15 }
  const result = forecast({ now: at(10, 10), entries: [breast], profile, weights: [weight] })
  assert.equal(result.intervalMin, 140)
  assert.equal(result.lastFeedMl, null)
  assert.equal(result.lastFeedSummary, '직수 15분')
  assert.equal(result.todayBreastCount, 1)
  assert.equal(result.todayBottleMl, 0)
  assert.match(result.basis, /0mL·직수 1회/)
})

it('keeps the previous evening feed across midnight and updates the day label and total', () => {
  const entries = [bottle(at(23), 60)]
  const before = forecast({ now: at(23, 30), entries })
  assert.match(before.timeLabel, /^내일 /)
  assert.equal(before.targetMs, +at(1, 30, 21))
  const after = forecast({ now: at(0, 5, 21), entries })
  assert.equal(after.lastFeedMs, +at(23))
  assert.equal(after.targetMs, before.targetMs)
  assert.equal(after.timeLabel, before.timeLabel.replace('내일 ', ''))
  assert.equal(after.todayBottleMl, 0)
})

it('uses the first-week reference of 30–60mL without a weight', () => {
  const result = forecast({ now: at(10), entries: [bottle(at(9), 45)], profile: { ...profile, birth: '2026-12-15' } })
  assert.deepEqual(result.volumeRef, { kind: 'first_week', perFeedMin: 30, perFeedMax: 60, expectedPerFeedMl: 45 })
  assert.equal(result.intervalMin, 150)
  assert.match(result.basis, /^AAP 첫 주 2~3시간/)
})

it('uses the ±15 minute status boundaries', () => {
  const entries = [bottle(at(9))]
  assert.equal(forecast({ now: at(11, 14), entries }).status, 'upcoming')
  assert.equal(forecast({ now: at(11, 15), entries }).badge, '약 15분 후')
  assert.equal(forecast({ now: at(11, 45), entries }).status, 'due_soon')
  const overdue = forecast({ now: at(11, 46), entries })
  assert.equal(overdue.status, 'overdue')
  assert.equal(overdue.badge, '참고 +16분')
  assert.equal(overdue.headline, '지금쯤 수유 참고')
})

it('keeps timing guidance when weight is missing or the baby is at least six calendar months old', () => {
  const entries = [bottle(at(9), 90)]
  const now = at(10)
  const noWeight = forecast({ now, entries, profile })
  assert.equal(noWeight.volumeRef, null)
  assert.equal(noWeight.lastFeedSummary, '90mL')
  const older = forecast({ now, entries, weights: [weight], profile: { ...profile, birth: '2026-06-20' } })
  assert.equal(older.volumeRef, null)
  assert.equal(older.intervalMin, 240)
  assert.match(older.basis, /^AAP 3.5~4.5시간/)
})

it('uses a legacy weight when no active record exists and caps the daily reference', () => {
  const result = forecast({
    now: at(10),
    entries: [bottle(at(9), 120)],
    profile: { ...profile, formulaRef: { measuredOn: '2026-12-19', weightKg: 7, eligible: false } },
    weights: [{ ...weight, entry: { time: at(12).toISOString(), weightKg: 4 } }],
  })
  assert.deepEqual(result.volumeRef, { kind: 'weight_based', dailyRefMl: 960, capped: true, perFeedMin: 120, perFeedMax: 160, expectedPerFeedMl: 120 })
})

it('averages only the latest four plausible gaps with both endpoints in the last day', () => {
  const entries = [at(13, 50, 19), at(14, 50, 19), at(16, 50, 19), at(22, 40, 19),
    at(6), at(7), at(7, 10), at(8, 40), at(11, 10), at(14, 10)].map(time => bottle(time))
  const result = forecast({ now: at(14, 30), entries })
  assert.equal(result.recentGapMin, 120)
  assert.equal(result.intervalMin, 135)
})

it('returns null with no usable feed or a feed older than 24 hours', () => {
  const now = at(10)
  assert.equal(estimateNextFeeding({ now, entries: [bottle(at(11))] }), null)
  assert.equal(estimateNextFeeding({ now, entries: [bottle(at(9, 59, 19))] }), null)
  assert.ok(estimateNextFeeding({ now, entries: [bottle(at(10, 0, 19))] }))
})
