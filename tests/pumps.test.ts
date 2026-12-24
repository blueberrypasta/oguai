import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import handleSync from '../netlify/functions/sync.mts'
import { buildAnalytics } from '../src/lib/analytics'
import { summarizeCare, type CareEntry } from '../src/lib/care'
import { buildBabyContext } from '../src/lib/context'
import { buildFormulaComparison } from '../src/lib/formula'
import { buildGlance } from '../src/lib/glance'
import { phase } from '../src/lib/leaps'
import {
  deletePumpEntry,
  emptyState,
  isAppState,
  liveEntries,
  maxStamp,
  mergeAppState,
  nextStamp,
  replaceState,
  savePumpEntry,
  type AppState,
} from '../src/lib/merge'
import {
  buildPumpAnalytics,
  formatPumpAmount,
  getPumpCellState,
  isValidPumpEntry,
  parseLocalDateTimeInput,
  parsePumpAmountInput,
  summarizePumpsHome,
  type PumpRecord,
} from '../src/lib/pumps'

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

function localISO(y: number, m: number, d: number, hh = 0, mm = 0, ss = 0, ms = 0): string {
  const dt = new Date(y, m - 1, d, hh, mm, ss, ms)
  const offMin = -dt.getTimezoneOffset()
  const sign = offMin >= 0 ? '+' : '-'
  const absMin = Math.abs(offMin)
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}T${pad2(dt.getHours())}:${pad2(dt.getMinutes())}:${pad2(dt.getSeconds())}.${String(dt.getMilliseconds()).padStart(3, '0')}${sign}${pad2(Math.floor(absMin / 60))}:${pad2(absMin % 60)}`
}

describe('pump input parsing & validation', () => {
  it('distinguishes blank (missing) from 0 mL and rejects invalid input', () => {
    assert.deepEqual(parsePumpAmountInput(''), { ok: true, value: undefined })
    assert.deepEqual(parsePumpAmountInput('   '), { ok: true, value: undefined })
    assert.deepEqual(parsePumpAmountInput('0'), { ok: true, value: 0 })
    assert.deepEqual(parsePumpAmountInput('0.0'), { ok: true, value: 0 })
    assert.deepEqual(parsePumpAmountInput('85.5'), { ok: true, value: 85.5 })
    assert.deepEqual(parsePumpAmountInput('2000'), { ok: true, value: 2000 })

    for (const bad of ['-1', '-0.1', 'abc', '12a', '1e3', '2000.1', 'NaN', 'Infinity', '12..3']) {
      const res = parsePumpAmountInput(bad)
      assert.equal(res.ok, false, `expected invalid for ${bad}`)
    }

    assert.equal(formatPumpAmount(undefined), '용량 미입력')
    assert.equal(formatPumpAmount(0), '0 mL')
    assert.equal(formatPumpAmount(95), '95 mL')

    assert.equal(parseLocalDateTimeInput('2026-02-30T10:00'), null)
    assert.equal(parseLocalDateTimeInput('invalid'), null)
    const validDt = parseLocalDateTimeInput('2026-12-13T22:30')
    assert.ok(validDt instanceof Date)
    assert.equal(validDt.getHours(), 22)
    assert.equal(validDt.getMinutes(), 30)

    assert.equal(isValidPumpEntry({ time: localISO(2026, 12, 13, 10, 0) }), true)
    assert.equal(isValidPumpEntry({ time: localISO(2026, 12, 13, 10, 0), amountMl: 0 }), true)
    assert.equal(isValidPumpEntry({ time: localISO(2026, 12, 13, 10, 0), amountMl: -5 }), false)
    assert.equal(isValidPumpEntry({ time: 'not-a-date', amountMl: 50 }), false)
  })
})

describe('pump home summary & +3h midnight rollover', () => {
  it('computes +3 elapsed hours across midnight from today to tomorrow and yesterday to today', () => {
    const sameDayNow = new Date(2026, 11, 13, 23, 0, 0, 0)
    const pumpsToday: PumpRecord[] = [
      { id: 'p1', entry: { time: localISO(2026, 12, 13, 22, 30), amountMl: 110 } },
    ]
    const s1 = summarizePumpsHome(pumpsToday, sameDayNow)
    assert.equal(s1.latest?.timeText, '22:30')
    assert.equal(s1.latest?.dateLabel, undefined)
    assert.equal(s1.next?.timeText, '01:30')
    assert.equal(s1.next?.dateLabel, '내일')
    assert.equal(s1.next?.isPast, false)
    assert.deepEqual(s1.today, {
      count: 1,
      totalMl: 110,
      measuredCount: 1,
      missingCount: 0,
      status: 'ok',
    })

    const afterMidnightNow = new Date(2026, 11, 14, 0, 45, 0, 0)
    const s2 = summarizePumpsHome(pumpsToday, afterMidnightNow)
    assert.equal(s2.latest?.timeText, '22:30')
    assert.equal(s2.latest?.dateLabel, '어제')
    assert.equal(s2.next?.timeText, '01:30')
    assert.equal(s2.next?.dateLabel, '오늘')
    assert.equal(s2.next?.isPast, false)
    assert.equal(s2.today.count, 0)
    assert.equal(s2.today.status, 'empty')

    const passedNow = new Date(2026, 11, 14, 2, 0, 0, 0)
    const s3 = summarizePumpsHome(pumpsToday, passedNow)
    assert.equal(s3.next?.isPast, true)
  })

  it('distinguishes zero mL from missing mL in today summary and ignores future entries for latest', () => {
    const now = new Date(2026, 11, 13, 15, 0, 0, 0)

    const missingOnly = summarizePumpsHome(
      [{ id: 'm1', entry: { time: localISO(2026, 12, 13, 10, 0) } }],
      now
    )
    assert.equal(missingOnly.today.status, 'missing')
    assert.equal(missingOnly.today.count, 1)
    assert.equal(missingOnly.today.measuredCount, 0)

    const zeroOnly = summarizePumpsHome(
      [{ id: 'z1', entry: { time: localISO(2026, 12, 13, 10, 0), amountMl: 0 } }],
      now
    )
    assert.equal(zeroOnly.today.status, 'ok')
    assert.equal(zeroOnly.today.count, 1)
    assert.equal(zeroOnly.today.totalMl, 0)
    assert.equal(zeroOnly.today.measuredCount, 1)

    const partial = summarizePumpsHome(
      [
        { id: 'a1', entry: { time: localISO(2026, 12, 13, 9, 0), amountMl: 95 } },
        { id: 'a2', entry: { time: localISO(2026, 12, 13, 12, 0) } },
        { id: 'future', entry: { time: localISO(2026, 12, 13, 18, 0), amountMl: 100 } },
      ],
      now
    )
    assert.equal(partial.latest?.record.id, 'a2')
    assert.equal(partial.today.status, 'partial')
    assert.equal(partial.today.count, 3)
    assert.equal(partial.today.missingCount, 1)
  })
})

describe('pump analytics across hour/day/week/month', () => {
  const pumps: PumpRecord[] = [
    { id: 'p-oct', entry: { time: localISO(2026, 10, 20, 8, 15), amountMl: 70 } },
    { id: 'p-mon', entry: { time: localISO(2026, 12, 7, 9, 0), amountMl: 100 } },
    { id: 'p-sun-1', entry: { time: localISO(2026, 12, 13, 8, 10), amountMl: 0 } },
    { id: 'p-sun-2', entry: { time: localISO(2026, 12, 13, 8, 45) } },
    { id: 'p-sun-3', entry: { time: localISO(2026, 12, 13, 14, 20), amountMl: 130, note: '오후' } },
  ]

  it('aggregates hourly buckets on selected date and distinguishes 0 mL vs missing vs partial', () => {
    const res = buildPumpAnalytics(pumps, 'hour', new Date(2026, 11, 13, 16, 0))
    assert.equal(res.buckets.length, 24)
    assert.equal(res.totals.count, 3)
    assert.equal(res.totals.totalMl, 130)
    assert.equal(res.totals.measuredCount, 2)
    assert.equal(res.totals.missingCount, 1)

    const h8 = res.buckets[8]
    assert.equal(h8.count, 2)
    assert.equal(h8.events.length, 2)
    assert.equal(getPumpCellState(h8, 'ml').status, 'partial')
    assert.equal(getPumpCellState(h8, 'ml').value, 0)

    const h14 = res.buckets[14]
    assert.equal(getPumpCellState(h14, 'ml').status, 'ok')
    assert.equal(getPumpCellState(h14, 'ml').value, 130)
    assert.equal(h14.events[0].note, '오후')

    const h0 = res.buckets[0]
    assert.equal(getPumpCellState(h0, 'ml').status, 'empty')
  })

  it('aggregates 1-week (day), 8-week (week), and 1-year (month) buckets consistently', () => {
    const anchor = new Date(2026, 11, 13, 12, 0)

    const weekRes = buildPumpAnalytics(pumps, 'day', anchor)
    assert.equal(weekRes.buckets.length, 7)
    assert.equal(weekRes.buckets[0].totalMl, 100)
    assert.equal(weekRes.buckets[6].count, 3)
    assert.equal(weekRes.buckets[6].totalMl, 130)
    assert.equal(weekRes.totals.count, 4)

    const eightWeekRes = buildPumpAnalytics(pumps, 'week', anchor)
    assert.equal(eightWeekRes.buckets.length, 8)
    assert.equal(eightWeekRes.buckets[0].totalMl, 70)
    assert.equal(eightWeekRes.buckets[7].totalMl, 230)
    assert.equal(eightWeekRes.totals.count, 5)

    const yearRes = buildPumpAnalytics(pumps, 'month', anchor)
    assert.equal(yearRes.buckets.length, 12)
    assert.equal(yearRes.buckets[9].totalMl, 70)
    assert.equal(yearRes.buckets[11].totalMl, 230)
    assert.equal(yearRes.totals.totalMl, 300)
  })
})

describe('synced pumps map, tombstones, backward compatibility & feeding isolation', () => {
  it('syncs, tombstones, merges, and restores backups backward-compatibly without affecting feeding logic', async (t) => {
    const now = new Date(2026, 11, 13, 15, 0, 0, 0)

    // Legacy state without pumps field passes validation and merges cleanly
    const legacyBackup: AppState = {
      profile: {
        at: 1000,
        value: { name: '봄이', due: '2026-12-01', birth: '2026-12-01', photo: '' },
      },
      checks: {},
      care: {
        f1: { at: 1000, value: { kind: 'feeding', method: 'formula', amountMl: 120, time: localISO(2026, 12, 13, 10, 0) } },
      },
      diary: {},
      chat: {},
      chatCleared: 0,
    }
    assert.equal(isAppState(legacyBackup), true)

    let s = savePumpEntry(legacyBackup, 'pump-1', {
      time: localISO(2026, 12, 13, 9, 0),
      amountMl: 85,
      note: '아침',
    })
    s = savePumpEntry(s, 'pump-2', {
      time: localISO(2026, 12, 13, 12, 0),
      amountMl: 0,
    })
    assert.equal(liveEntries(s.pumps ?? {}).length, 2)
    assert.ok(maxStamp(s) >= s.pumps!['pump-2'].at)

    // Edit & delete tombstone survives merge with pre-delete state
    const edited = savePumpEntry(s, 'pump-1', {
      time: localISO(2026, 12, 13, 9, 15),
      amountMl: 95,
    })
    const deleted = deletePumpEntry(edited, 'pump-2')
    assert.equal(deleted.pumps!['pump-2'].value, null)

    const merged = mergeAppState(s, deleted)
    assert.equal(merged.pumps!['pump-2'].value, null)
    assert.deepEqual(
      liveEntries(merged.pumps ?? {}).map(([id, entry]) => [id, entry.amountMl]),
      [['pump-1', 95]]
    )

    // Backward-compatible replaceState with legacy backup tombstones current pumps
    const restoredLegacy = replaceState(deleted, legacyBackup)
    assert.equal(restoredLegacy.pumps!['pump-1'].value, null)
    assert.equal(restoredLegacy.pumps!['pump-2'].value, null)
    assert.equal(liveEntries(restoredLegacy.pumps ?? {}).length, 0)

    // Invalid pump map fails isAppState & sync PUT
    assert.equal(
      isAppState({
        ...deleted,
        pumps: { bad: { at: 1, value: { time: localISO(2026, 12, 13, 9, 0), amountMl: -10 } } },
      }),
      false
    )

    const email = 'parent@example.test'
    const env = new Map([['ALLOWED_EMAILS', email]])
    const globals = {
      Netlify: { env: { get: (key: string) => env.get(key) } },
      netlifyIdentityContext: { user: { email, sub: 'test', app_metadata: { provider: 'google' } } },
      netlifyBlobsContext: Buffer.from(
        JSON.stringify({
          siteID: 'site',
          token: 't',
          edgeURL: 'https://blobs.example.test',
          uncachedEdgeURL: 'https://blobs.example.test',
        })
      ).toString('base64'),
    }
    const original = Object.fromEntries(Object.keys(globals).map((k) => [k, Reflect.get(globalThis, k)]))
    Object.assign(globalThis, globals)
    t.after(() => Object.assign(globalThis, original))

    let stored: string | undefined
    t.mock.method(globalThis, 'fetch', async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method?.toUpperCase() === 'GET') {
        return stored ? new Response(stored, { headers: { etag: '"1"' } }) : new Response(null, { status: 404 })
      }
      stored = String(init?.body)
      return new Response(null, { status: 200, headers: { etag: '"2"' } })
    })

    const validSync = await handleSync(
      new Request('https://app.example.test/api/sync', { method: 'PUT', body: JSON.stringify(deleted) })
    )
    assert.equal(validSync.status, 200)
    const syncedJson = await validSync.json()
    assert.equal(syncedJson.data.pumps['pump-1'].value.amountMl, 95)
    assert.equal(syncedJson.data.pumps['pump-2'].value, null)

    const invalidSync = await handleSync(
      new Request('https://app.example.test/api/sync', {
        method: 'PUT',
        body: JSON.stringify({
          ...emptyState(),
          pumps: { bad: { at: 1, value: { time: localISO(2026, 12, 13, 9, 0), amountMl: 9999 } } },
        }),
      })
    )
    assert.equal(invalidSync.status, 400)

    // Pumping records never count as intake or affect feeding logic
    const careEntries: CareEntry[] = liveEntries(deleted.care ?? {}).map(([, e]) => e)
    const careSummary = summarizeCare(careEntries, now)
    assert.equal(careSummary.feedings, 1)
    assert.equal(careSummary.totalMl, 120)

    const glance = buildGlance(careEntries, now)
    assert.equal(glance.today.length, 1)

    const analytics = buildAnalytics(careEntries, 'hour', now)
    assert.equal(analytics.totals.pumpedCount, 0)
    assert.equal(analytics.totals.pumpedMl, 0)
    assert.equal(analytics.totals.bottleMl, 120)

    const formula = buildFormulaComparison({
      entries: careEntries,
      selectedDay: now,
      now,
      profile: deleted.profile.value ?? undefined,
    })
    assert.equal(formula.day.formulaMl, 120)
    assert.equal(formula.day.mixedDetected, false)

    const ctx = buildBabyContext(deleted, now, '교정 1주', phase('2026-12-01', '2026-12-13'), careSummary)
    assert.equal(ctx.includes('95'), false)
    assert.ok(nextStamp(deleted) > maxStamp(deleted))
  })
})
