import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildAnalytics,
  canStepForward,
  clampAnchorToNow,
  getIntakeCellState,
  getPeriodDisplay,
  isSameLocalDay,
  isSamePeriod,
  parseLocalDateInput,
  shiftAnchorDate,
  type CareEntry,
} from '../src/lib/analytics'

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

function localISO(y: number, m: number, d: number, hh = 0, mm = 0, ss = 0, ms = 0): string {
  const dt = new Date(y, m - 1, d, hh, mm, ss, ms)
  const offMin = -dt.getTimezoneOffset()
  const sign = offMin >= 0 ? '+' : '-'
  const absMin = Math.abs(offMin)
  const oh = pad2(Math.floor(absMin / 60))
  const om = pad2(absMin % 60)
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}T${pad2(dt.getHours())}:${pad2(dt.getMinutes())}:${pad2(dt.getSeconds())}.${String(dt.getMilliseconds()).padStart(3, '0')}${sign}${oh}:${om}`
}

function offsetFromLocal(y: number, m: number, d: number, hh: number, shiftHours: number): string {
  const targetMs = new Date(y, m - 1, d, hh, 0, 0, 0).getTime()
  const localOffMin = -new Date(targetMs).getTimezoneOffset()
  const customOffMin = localOffMin + shiftHours * 60
  const shifted = new Date(targetMs + customOffMin * 60_000)
  const sign = customOffMin >= 0 ? '+' : '-'
  const abs = Math.abs(customOffMin)
  const oh = pad2(Math.floor(abs / 60))
  const om = pad2(abs % 60)
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}T${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}:00${sign}${oh}:${om}`
}

describe('analytics local date grouping & totals', () => {
  it('groups hour mode strictly by local 24h day boundaries and converts offsets', () => {
    const anchor = new Date(2026, 11, 12, 14, 30, 0, 0) // 2026-12-12
    const entries: CareEntry[] = [
      { kind: 'feeding', time: localISO(2026, 12, 11, 23, 59, 59, 999), method: 'formula', amountMl: 99 },
      { kind: 'feeding', time: localISO(2026, 12, 12, 0, 0, 0, 0), method: 'formula', amountMl: 120 },
      { kind: 'feeding', time: offsetFromLocal(2026, 12, 12, 23, 2), method: 'pumped', amountMl: 80 },
      { kind: 'feeding', time: localISO(2026, 12, 13, 0, 0, 0, 0), method: 'formula', amountMl: 50 },
    ]

    const res = buildAnalytics(entries, 'hour', anchor)
    assert.equal(res.buckets.length, 24)
    assert.equal(res.totals.feedingCount, 2)
    assert.equal(res.totals.formulaMl, 120)
    assert.equal(res.totals.pumpedMl, 80)
    assert.equal(res.totals.bottleMl, 200)
    assert.equal(res.buckets[0].bottleMl, 120)
    assert.equal(res.buckets[23].bottleMl, 80)
  })

  it('groups day mode Monday-to-Sunday with exact week boundaries', () => {
    // 2026-12-09 is Wednesday; week is Mon 2026-12-07 .. Sun 2026-12-13
    const anchor = new Date(2026, 11, 9, 12, 0, 0, 0)
    const entries: CareEntry[] = [
      { kind: 'diaper', time: localISO(2026, 12, 6, 23, 59, 59, 999), diaperType: 'poop' },
      { kind: 'diaper', time: localISO(2026, 12, 7, 0, 0, 0, 0), diaperType: 'pee' },
      { kind: 'diaper', time: localISO(2026, 12, 13, 23, 59, 59, 999), diaperType: 'both' },
      { kind: 'diaper', time: localISO(2026, 12, 14, 0, 0, 0, 0), diaperType: 'poop' },
    ]

    const res = buildAnalytics(entries, 'day', anchor)
    assert.equal(res.buckets.length, 7)
    assert.equal(res.buckets[0].shortLabel, '월')
    assert.equal(res.buckets[6].shortLabel, '일')
    assert.equal(res.buckets[0].peeCount, 1)
    assert.equal(res.buckets[0].poopCount, 0)
    assert.equal(res.buckets[6].peeCount, 1)
    assert.equal(res.buckets[6].poopCount, 1)
    assert.equal(res.buckets[6].bothCount, 1)
    assert.equal(res.totals.diaperCount, 2)
    assert.equal(res.totals.peeCount, 2)
    assert.equal(res.totals.poopCount, 1)
  })

  it('groups week mode as 8 consecutive Monday-starting weeks', () => {
    // Anchor Sun 2026-12-13 -> last week starts Mon 2026-12-07; first week starts Mon 2026-10-19
    const anchor = new Date(2026, 11, 13, 9, 0, 0, 0)
    const entries: CareEntry[] = [
      { kind: 'feeding', time: localISO(2026, 10, 18, 23, 59, 59, 999), method: 'breast_left', durationMin: 15 },
      { kind: 'feeding', time: localISO(2026, 10, 19, 0, 0, 0, 0), method: 'breast_left', durationMin: 12 },
      { kind: 'feeding', time: localISO(2026, 12, 7, 8, 0, 0, 0), method: 'breast_both', durationMin: 18 },
      { kind: 'feeding', time: localISO(2026, 12, 14, 0, 0, 0, 0), method: 'breast_right', durationMin: 20 },
    ]

    const res = buildAnalytics(entries, 'week', anchor)
    assert.equal(res.buckets.length, 8)
    assert.equal(res.buckets[0].key, '2026-10-19')
    assert.equal(res.buckets[7].key, '2026-12-07')
    assert.equal(res.buckets[0].breastMin, 12)
    assert.equal(res.buckets[7].breastMin, 18)
    assert.equal(res.totals.breastMin, 30)

    const prevAnchor = shiftAnchorDate(anchor, 'week', -1)
    const prevRes = buildAnalytics(entries, 'week', prevAnchor)
    assert.equal(prevRes.buckets[7].key, '2026-10-12')
  })

  it('groups month mode across 12 months of selected year and clamps leap-day shifts', () => {
    const leapAnchor = new Date(2024, 1, 29, 0, 0, 0, 0)
    const nextYear = shiftAnchorDate(leapAnchor, 'month', 1)
    assert.equal(nextYear.getFullYear(), 2025)
    assert.equal(nextYear.getMonth(), 1)
    assert.equal(nextYear.getDate(), 28)

    const entries: CareEntry[] = [
      { kind: 'feeding', time: localISO(2025, 12, 31, 23, 59, 59, 999), method: 'formula', amountMl: 100 },
      { kind: 'feeding', time: localISO(2026, 1, 1, 0, 0, 0, 0), method: 'formula', amountMl: 110 },
      { kind: 'feeding', time: localISO(2026, 12, 31, 23, 59, 59, 999), method: 'pumped', amountMl: 90 },
      { kind: 'feeding', time: localISO(2027, 1, 1, 0, 0, 0, 0), method: 'formula', amountMl: 130 },
    ]

    const res = buildAnalytics(entries, 'month', new Date(2026, 5, 15))
    assert.equal(res.buckets.length, 12)
    assert.equal(res.buckets[0].bottleMl, 110)
    assert.equal(res.buckets[11].bottleMl, 90)
    assert.equal(res.totals.bottleMl, 200)
  })

  it('accurately counts pee, poop, and both diapers and distinguishes empty vs missing intake', () => {
    const anchor = new Date(2026, 11, 7) // Mon 2026-12-07 .. Sun 2026-12-13
    const entries: CareEntry[] = [
      // Mon: empty (0 records)
      // Tue: formula with missing amountMl
      { kind: 'feeding', time: localISO(2026, 12, 8, 10, 0), method: 'formula' },
      // Wed: formula with 120mL + pumped with missing amountMl (partial)
      { kind: 'feeding', time: localISO(2026, 12, 9, 9, 0), method: 'formula', amountMl: 120 },
      { kind: 'feeding', time: localISO(2026, 12, 9, 12, 0), method: 'pumped' },
      // Thu: direct breastfeeding only (missing duration on 1, 15min on 1)
      { kind: 'feeding', time: localISO(2026, 12, 10, 8, 0), method: 'breast_left', durationMin: 15 },
      { kind: 'feeding', time: localISO(2026, 12, 10, 11, 0), method: 'breast_right' },
      // Fri: diapers pee + poop + both
      { kind: 'diaper', time: localISO(2026, 12, 11, 7, 0), diaperType: 'pee' },
      { kind: 'diaper', time: localISO(2026, 12, 11, 9, 0), diaperType: 'poop', color: 'yellow' },
      { kind: 'diaper', time: localISO(2026, 12, 11, 14, 0), diaperType: 'both', color: 'brown' },
    ]

    const res = buildAnalytics(entries, 'day', anchor)
    const mon = getIntakeCellState(res.buckets[0], 'ml')
    const tue = getIntakeCellState(res.buckets[1], 'ml')
    const wed = getIntakeCellState(res.buckets[2], 'ml')
    const thuMl = getIntakeCellState(res.buckets[3], 'ml')
    const thuMin = getIntakeCellState(res.buckets[3], 'min')
    const tueCount = getIntakeCellState(res.buckets[1], 'count')

    assert.equal(mon.status, 'empty')
    assert.equal(tue.status, 'missing')
    assert.equal(tue.missingCount, 1)
    assert.equal(tueCount.status, 'ok')
    assert.equal(tueCount.value, 1)

    assert.equal(wed.status, 'partial')
    assert.equal(wed.value, 120)
    assert.equal(wed.missingCount, 1)

    assert.equal(thuMl.status, 'none')
    assert.equal(thuMin.status, 'partial')
    assert.equal(thuMin.value, 15)
    assert.equal(thuMin.missingCount, 1)

    const fri = res.buckets[4]
    assert.equal(fri.diaperCount, 3)
    assert.equal(fri.peeCount, 2)
    assert.equal(fri.poopCount, 2)
    assert.equal(fri.bothCount, 1)

    assert.equal(res.totals.feedingCount, 5)
    assert.equal(res.totals.bottleMl, 120)
    assert.equal(res.totals.bottleMissingCount, 2)
    assert.equal(res.totals.breastMin, 15)
    assert.equal(res.totals.breastMissingCount, 1)
  })

  it('validates date parsing, period equality, and ignores invalid timestamps', () => {
    assert.equal(parseLocalDateInput('2026-02-30'), null)
    const valid = parseLocalDateInput('2026-12-12')
    assert.ok(valid)
    assert.equal(isSamePeriod(new Date(2026, 11, 7), new Date(2026, 11, 13), 'day'), true)
    assert.equal(isSamePeriod(new Date(2026, 11, 6), new Date(2026, 11, 7), 'day'), false)

    const res = buildAnalytics(
      [{ kind: 'feeding', time: 'not-a-date', method: 'formula', amountMl: 100 }],
      'hour',
      valid
    )
    assert.equal(res.totals.feedingCount, 0)
  })

  it('prevents stepping into the future and formats Korean date, weekday, and range labels', () => {
    const now = new Date(2026, 11, 13, 15, 30, 0, 0) // Sun 2026-12-13
    const yesterday = new Date(2026, 11, 12, 9, 0, 0, 0) // Sat 2026-12-12
    const future = new Date(2026, 11, 14, 10, 0, 0, 0)

    assert.equal(isSameLocalDay(clampAnchorToNow(future, now), now), true)
    assert.equal(canStepForward(now, 'hour', now), false)
    assert.equal(canStepForward(yesterday, 'hour', now), true)
    assert.equal(canStepForward(yesterday, 'day', now), false) // same Mon-Sun week
    assert.equal(canStepForward(new Date(2026, 11, 6), 'day', now), true) // previous week
    assert.equal(canStepForward(now, 'month', now), false)
    assert.equal(canStepForward(new Date(2025, 11, 31), 'month', now), true)

    const todaySummary = buildAnalytics([], 'hour', now)
    const todayDisplay = getPeriodDisplay(now, 'hour', now, todaySummary)
    assert.equal(todayDisplay.primaryLabel, '12월 13일 (일)')
    assert.equal(todayDisplay.badge, '오늘')
    assert.equal(todayDisplay.prevLabel, '이전 날')
    assert.equal(todayDisplay.nextLabel, '다음 날')

    const yestSummary = buildAnalytics([], 'hour', yesterday)
    const yestDisplay = getPeriodDisplay(yesterday, 'hour', now, yestSummary)
    assert.equal(yestDisplay.primaryLabel, '12월 12일 (토)')
    assert.equal(yestDisplay.badge, '어제')

    const weekDisplay = getPeriodDisplay(now, 'day', now, buildAnalytics([], 'day', now))
    assert.equal(weekDisplay.primaryLabel, '12.07 ~ 12.13')
    assert.equal(weekDisplay.badge, '이번 주')

    const eightWeekDisplay = getPeriodDisplay(now, 'week', now, buildAnalytics([], 'week', now))
    assert.equal(eightWeekDisplay.primaryLabel, '10.19 ~ 12.13')
    assert.equal(eightWeekDisplay.badge, '최근 8주')

    const yearDisplay = getPeriodDisplay(now, 'month', now, buildAnalytics([], 'month', now))
    assert.equal(yearDisplay.primaryLabel, '2026년')
    assert.equal(yearDisplay.badge, '올해')
  })

  it('produces consistent poop and pee bucket counts for shared-max paired diaper bars across all periods', () => {
    const anchor = new Date(2026, 11, 13, 12, 0, 0, 0) // Sun 2026-12-13
    const entries: CareEntry[] = [
      // Hour 01: poop only (1)
      { kind: 'diaper', time: localISO(2026, 12, 13, 1, 10), diaperType: 'poop' },
      // Hour 08: pee only (3)
      { kind: 'diaper', time: localISO(2026, 12, 13, 8, 5), diaperType: 'pee' },
      { kind: 'diaper', time: localISO(2026, 12, 13, 8, 25), diaperType: 'pee' },
      { kind: 'diaper', time: localISO(2026, 12, 13, 8, 50), diaperType: 'pee' },
      // Hour 14: both (1) + poop (1) => poop 2, pee 1
      { kind: 'diaper', time: localISO(2026, 12, 13, 14, 0), diaperType: 'both' },
      { kind: 'diaper', time: localISO(2026, 12, 13, 14, 30), diaperType: 'poop' },
    ]

    for (const period of ['hour', 'day', 'week', 'month'] as const) {
      const res = buildAnalytics(entries, period, anchor)
      const sharedMax = Math.max(0, ...res.buckets.map((b) => Math.max(b.poopCount, b.peeCount)))
      if (period === 'hour') {
        assert.equal(sharedMax, 3)
        assert.equal(res.buckets[1].poopCount, 1)
        assert.equal(res.buckets[1].peeCount, 0)
        assert.equal(res.buckets[8].poopCount, 0)
        assert.equal(res.buckets[8].peeCount, 3)
        assert.equal(res.buckets[14].poopCount, 2)
        assert.equal(res.buckets[14].peeCount, 1)
        assert.equal(res.buckets[0].diaperCount, 0)
      } else {
        assert.equal(sharedMax, 4)
        const last = res.buckets[res.buckets.length - 1]
        assert.equal(last.poopCount, 3)
        assert.equal(last.peeCount, 4)
        assert.equal(last.bothCount, 1)
      }
    }
  })
})

it('combines same-minute formula and fed expressed milk into one bottle session across all analytics periods', () => {
  const anchor = new Date(2026, 11, 19, 11, 0)
  const entries: CareEntry[] = [
    {kind:'feeding',method:'formula',amountMl:47,time:localISO(2026,12,19,10,30,0,0)},
    {kind:'feeding',method:'pumped',amountMl:23,time:localISO(2026,12,19,10,30,30,0)},
  ]
  for (const period of ['hour','day','week','month'] as const) {
    const stats = buildAnalytics(entries,period,anchor)
    const bucket = stats.buckets.find(b=>b.mixedCount===1)
    assert.equal(bucket?.bottleMl,70)
    assert.equal(bucket?.feedingCount,1)
    assert.equal(stats.totals.mixedCount,1)
    assert.equal(stats.totals.feedingCount,1)
    assert.equal(stats.totals.bottleCount,1)
    assert.equal(stats.totals.bottleMl,70)
    assert.equal(stats.totals.formulaMl,47)
    assert.equal(stats.totals.pumpedMl,23)
  }
})

it('retains partial bottle amounts and separate sessions in analytics', () => {
  const anchor = new Date(2026,11,19,11,0)
  const f: CareEntry = {kind:'feeding',method:'formula',amountMl:47,time:localISO(2026,12,19,10,30,0,0)}
  const p: CareEntry = {kind:'feeding',method:'pumped',time:localISO(2026,12,19,10,30,30,0)}
  const partial = buildAnalytics([f,p],'hour',anchor).totals
  assert.equal(partial.mixedCount,1)
  assert.equal(partial.bottleMl,47)
  assert.equal(partial.bottleMissingCount,1)
  const separate = buildAnalytics([f,p,{...p}],'hour',anchor).totals
  assert.equal(separate.feedingCount,3)
  assert.equal(separate.mixedCount,0)
})
