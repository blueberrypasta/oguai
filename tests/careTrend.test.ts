import assert from 'node:assert/strict'
import { it } from 'node:test'
import {buildAnalytics, type CareEntry} from '../src/lib/analytics'
import {careTrendValue, resolveAapGraphRef, summarizeDayBottles, summarizePerFeeding} from '../src/lib/careTrend'
import type {WeightRecord} from '../src/lib/weights'

it('graphs consumed mixed milk once, separates diaper counts and leaves missing/future data unplotted', () => {
  const at = (hour: number) => new Date(2026, 11, 20, hour)
  const entries: CareEntry[] = [
    {kind:'feeding', method:'formula', amountMl:47, time:at(8).toISOString()},
    {kind:'feeding', method:'pumped', amountMl:23, time:at(8).toISOString()},
    {kind:'feeding', method:'pumped', time:at(9).toISOString()},
    {kind:'diaper', diaperType:'both', time:at(8).toISOString()},
    {kind:'diaper', diaperType:'pee', time:at(9).toISOString()},
    {kind:'diaper', diaperType:'poop', time:at(11).toISOString()},
  ]
  const {buckets} = buildAnalytics(entries, 'hour', at(10))
  const now = at(10).getTime()
  assert.equal(careTrendValue(buckets[8], 'ml', now), 70)
  assert.equal(careTrendValue(buckets[8], 'perFeed', now), 70)
  assert.equal(careTrendValue(buckets[8], 'feed', now), 1)
  assert.equal(careTrendValue(buckets[8], 'pee', now), 1)
  assert.equal(careTrendValue(buckets[8], 'poop', now), 1)
  assert.equal(careTrendValue(buckets[9], 'poop', now), 0)
  assert.equal(careTrendValue(buckets[9], 'ml', now), null)
  assert.equal(careTrendValue(buckets[9], 'perFeed', now), null)
  assert.equal(careTrendValue(buckets[7], 'pee', now), null)
  assert.equal(careTrendValue(buckets[11], 'poop', now), null)
})

it('computes per-feeding average, min and max across bottle sessions excluding missing, breast and future entries', () => {
  const at = (hour: number, min = 0) => new Date(2026, 11, 20, hour, min)
  const entries: CareEntry[] = [
    {kind:'feeding', method:'formula', amountMl:40, time:at(7, 10).toISOString()},
    {kind:'feeding', method:'pumped', amountMl:30, time:at(7, 10).toISOString()},
    {kind:'feeding', method:'formula', amountMl:90, time:at(9, 0).toISOString()},
    {kind:'feeding', method:'pumped', amountMl:110, time:at(9, 45).toISOString()},
    {kind:'feeding', method:'formula', time:at(10, 0).toISOString()},
    {kind:'feeding', method:'breast_both', durationMin:12, time:at(8, 30).toISOString()},
    {kind:'feeding', method:'formula', amountMl:150, time:at(12, 0).toISOString()},
  ]
  const summary = buildAnalytics(entries, 'hour', at(11))
  const now = at(11).getTime()
  assert.equal(careTrendValue(summary.buckets[7], 'perFeed', now), 70)
  assert.equal(careTrendValue(summary.buckets[9], 'perFeed', now), 100)
  assert.equal(careTrendValue(summary.buckets[10], 'perFeed', now), null)
  assert.equal(careTrendValue(summary.buckets[12], 'perFeed', now), null)
  assert.deepEqual(summarizePerFeeding(entries, summary.rangeStartMs, summary.rangeEndMs, now), {
    count: 3, missingCount: 1, avgMl: 90, minMl: 70, maxMl: 110,
  })
  assert.deepEqual(summarizePerFeeding([], summary.rangeStartMs, summary.rangeEndMs, now), {
    count: 0, missingCount: 0, avgMl: null, minMl: null, maxMl: null,
  })
})

it('resolves AAP reference lines and bands across day, week, first-week and per-feed views', () => {
  const now = new Date(2026, 5, 10, 14, 0)
  const profile = {name: '아기', birth: '2026-06-01', due: '2026-06-10', birthTime: '', photo: '', timeZone: 'Asia/Seoul'}
  const weights: WeightRecord[] = [{id: 'w1', entry: {weightKg: 3.624, time: new Date(2026, 5, 4, 9, 0).toISOString()}}]
  const daySummary = buildAnalytics([], 'day', now)
  const dayRef = resolveAapGraphRef({period: 'day', metric: 'ml', buckets: daySummary.buckets, anchor: now, now, profile, weights})
  assert.equal(dayRef.kind, 'line')
  if (dayRef.kind === 'line') {
    assert.equal(dayRef.latestValue, 600)
    assert.ok(dayRef.points.length >= 1)
  }

  const perFeedRef = resolveAapGraphRef({period: 'hour', metric: 'perFeed', buckets: [], anchor: now, now, profile, weights})
  assert.equal(perFeedRef.kind, 'band')
  if (perFeedRef.kind === 'band') {
    assert.equal(perFeedRef.min, 75)
    assert.equal(perFeedRef.max, 100)
  }

  const firstWeekNow = new Date(2026, 5, 5, 12, 0)
  const firstWeekRef = resolveAapGraphRef({period: 'hour', metric: 'perFeed', buckets: [], anchor: firstWeekNow, now: firstWeekNow, profile, weights: []})
  assert.equal(firstWeekRef.kind, 'band')
  if (firstWeekRef.kind === 'band') {
    assert.equal(firstWeekRef.min, 30)
    assert.equal(firstWeekRef.max, 60)
  }

  const noWeightRef = resolveAapGraphRef({period: 'day', metric: 'ml', buckets: daySummary.buckets, anchor: now, now, profile, weights: []})
  assert.equal(noWeightRef.kind, 'hint')
})

it('summarizes mixed bottle totals and direct breastfeeding for side-by-side AAP comparison', () => {
  const now = new Date(2026, 11, 20, 14, 0)
  const at = (hour: number, min = 0) => new Date(2026, 11, 20, hour, min).toISOString()
  const entries: CareEntry[] = [
    {kind: 'feeding', method: 'formula', amountMl: 60, time: at(8, 10)},
    {kind: 'feeding', method: 'pumped', amountMl: 40, time: at(8, 10)},
    {kind: 'feeding', method: 'formula', amountMl: 80, time: at(11, 0)},
    {kind: 'feeding', method: 'breast_both', durationMin: 12, time: at(13, 0)},
    {kind: 'feeding', method: 'formula', amountMl: 90, time: at(16, 0)},
  ]
  assert.deepEqual(summarizeDayBottles(entries, now, now), {
    totalMl: 180, formulaMl: 140, pumpedMl: 40, sessionCount: 2, measuredSessions: 2,
    missingSessions: 0, perFeedAvgMl: 90, breastCount: 1, breastMin: 12, isMixed: true,
  })
})

it('counts end-only direct feeding minutes in analytics and the daily comparison',()=>{
  const now=new Date(2026,11,20,10)
  const entries: CareEntry[]=[
    {kind:'feeding',method:'breast_left',time:new Date(2026,11,20,8,45).toISOString(),
      endTime:new Date(2026,11,20,9,2,30).toISOString()},
  ]
  assert.equal(buildAnalytics(entries,'hour',now).totals.breastMin,17.5)
  assert.equal(summarizeDayBottles(entries,now,now).breastMin,17.5)
})
