import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cToF, describeTemp, feverAlert, feverSpeech, isValidTempEntry, tempStatus, formatElapsedMin, type TempEntry } from '../src/lib/temps'
import { babyAgeDays, resolveStage } from '../src/lib/stage'
import { deleteTempEntry, emptyState, isAppState, maxStamp, mergeAppState, replaceState, saveTempEntry } from '../src/lib/merge'
import { buildBabyContext } from '../src/lib/context'
import { phase } from '../src/lib/leaps'
import { summarizeCare } from '../src/lib/care'

const now = new Date('2026-12-20T12:00:00.000Z')
const ago = (min: number) => new Date(+now - min * 60000).toISOString()
const rec = (entry: TempEntry, at = 1) => ({at, value: entry})

test('temp validation accepts readings, medicine-only doses and rejects junk', () => {
  assert.equal(isValidTempEntry({time: ago(1), tempC: 38.1}), true)
  assert.equal(isValidTempEntry({time: ago(1), medicine: '타이레놀', dose: '2.5ml'}), true)
  assert.equal(isValidTempEntry({time: ago(1)}), false)
  assert.equal(isValidTempEntry({time: ago(1), tempC: 50}), false)
  assert.equal(isValidTempEntry({time: ago(1), tempC: 37, method: 'toe'}), false)
  assert.equal(isValidTempEntry({time: 'nope', tempC: 37}), false)
  assert.equal(isValidTempEntry({time: ago(1), tempC: 37, extra: 1}), false)
})
test('status thresholds and °F conversion', () => {
  assert.equal(tempStatus(35.9), 'low')
  assert.equal(tempStatus(36.8), 'normal')
  assert.equal(tempStatus(37.5), 'mild')
  assert.equal(tempStatus(37.9), 'mild')
  assert.equal(tempStatus(38), 'fever')
  assert.equal(cToF(38.1), 100.6)
  assert.equal(cToF(37), 98.6)
  assert.equal(describeTemp({time: ago(1), tempC: 38.1, method: 'ear', medicine: '타이레놀', dose: '2.5ml'}), '38.1°C 귀 타이레놀 2.5ml')
  assert.equal(formatElapsedMin(0), '방금')
  assert.equal(formatElapsedMin(135), '2시간 15분 전')
})
test('fever alert is hidden with no logs in the last 24 hours', () => {
  assert.equal(feverAlert(undefined, now), null)
  assert.equal(feverAlert({}, now), null)
  assert.equal(feverAlert({old: rec({time: ago(24 * 60 + 1), tempC: 39})}, now), null)
  assert.equal(feverAlert({future: rec({time: ago(-10), tempC: 39})}, now), null)
  assert.equal(feverAlert({gone: {at: 2, value: null}}, now), null)
  assert.ok(feverAlert({edge: rec({time: ago(24 * 60), tempC: 39})}, now))
})
test('fever alert reports latest, delta, medicine elapsed and tolerates medicine-only logs', () => {
  const alert = feverAlert({
    a: rec({time: ago(300), tempC: 37.6}),
    b: rec({time: ago(90), tempC: 38.4, method: 'rectal'}),
    c: rec({time: ago(45), medicine: '타이레놀', dose: '2.5ml'}),
    d: {at: 5, value: null},
  }, now)!
  assert.equal(alert.latest?.entry.tempC, 38.4)
  assert.equal(alert.latest?.status, 'fever')
  assert.equal(alert.latest?.elapsedMin, 90)
  assert.equal(alert.deltaC, 0.8)
  assert.equal(alert.lastMedicine?.medicine, '타이레놀')
  assert.equal(alert.lastMedicine?.elapsedMin, 45)
  assert.equal(alert.count, 3)
  assert.match(feverSpeech(alert), /38.4도 발열/)
  const medOnly = feverAlert({c: rec({time: ago(10), medicine: '이부프로펜'})}, now)!
  assert.equal(medOnly.latest, null)
  assert.equal(medOnly.deltaC, null)
  assert.equal(medOnly.lastMedicine?.dose, undefined)
  const oldPrev = feverAlert({a: rec({time: ago(3000), tempC: 39}), b: rec({time: ago(20), tempC: 37.2})}, now)!
  assert.equal(oldPrev.deltaC, -1.8)
})
test('stage resolution: auto uses birth then due, manual wins', () => {
  const at = (d: string) => new Date(d + 'T12:00:00')
  assert.equal(babyAgeDays({birth: '2026-12-01', due: ''}, at('2026-12-20')), 19)
  assert.equal(babyAgeDays({birth: '', due: '2026-12-10'}, at('2026-12-20')), 10)
  assert.equal(babyAgeDays({birth: '', due: ''}, at('2026-12-20')), null)
  assert.equal(resolveStage('auto', {birth: '', due: ''}, at('2026-12-20')), 'newborn')
  assert.equal(resolveStage('auto', {birth: '2026-09-21', due: ''}, at('2026-12-20')), 'newborn') // day 90
  assert.equal(resolveStage('auto', {birth: '2026-09-20', due: ''}, at('2026-12-20')), 'growth') // day 91
  assert.equal(resolveStage('auto', {birth: '', due: '2026-12-30'}, at('2026-12-20')), 'newborn')
  assert.equal(resolveStage('growth', {birth: '2026-12-19', due: ''}, at('2026-12-20')), 'growth')
  assert.equal(resolveStage('newborn', {birth: '2025-01-01', due: ''}, at('2026-12-20')), 'newborn')
})
test('temps sync: save, delete tombstone, merge, replace and validation stay backward compatible', () => {
  const legacy = emptyState()
  assert.equal(legacy.temps, undefined)
  assert.equal(isAppState(legacy), true)
  assert.equal('temps' in mergeAppState(legacy, legacy), false)
  const saved = saveTempEntry(legacy, 't1', {time: ago(5), tempC: 38.2})
  assert.equal(saved.temps?.t1.value?.tempC, 38.2)
  assert.equal(saveTempEntry(legacy, 'bad id!', {time: ago(5), tempC: 38}), legacy)
  assert.equal(saveTempEntry(legacy, 't2', {time: ago(5)} as TempEntry), legacy)
  assert.equal(isAppState(saved), true)
  assert.equal(isAppState({...saved, temps: {t1: {at: 1, value: {time: 'x', tempC: 1}}}}), false)
  assert.ok(maxStamp(saved) >= saved.temps!.t1.at)
  assert.equal(deleteTempEntry(legacy, 'nope'), legacy)
  const deleted = deleteTempEntry(saved, 't1')
  assert.equal(deleted.temps?.t1.value, null)
  assert.equal(feverAlert(deleted.temps, now), null)
  const other = saveTempEntry(emptyState(), 't2', {time: ago(2), medicine: '타이레놀'})
  const merged = mergeAppState(saved, other)
  assert.deepEqual(Object.keys(merged.temps!), ['t1', 't2'])
  assert.deepEqual(merged, mergeAppState(other, saved))
  assert.equal(mergeAppState(deleted, saved).temps?.t1.value, null)
  const replaced = replaceState(saved, other)
  assert.equal(replaced.temps?.t1.value, null)
  assert.equal(replaced.temps?.t2.value?.medicine, '타이레놀')
  assert.equal(isAppState(JSON.parse(JSON.stringify(replaced))), true)
})
test('assistant context includes 24h temperature and medicine entries only when present', () => {
  const state = saveTempEntry(saveTempEntry(emptyState(), 'a', {time: ago(60), tempC: 38.3}), 'b', {time: ago(30), medicine: '타이레놀', dose: '2.5ml'})
  const actual = phase('2026-12-01', '2026-12-20')
  const summary = summarizeCare([], now)
  const text = buildBabyContext(state, now, '교정 2주', actual, summary)
  assert.match(text, /최근 24시간 체온·약 기록 2건/)
  assert.match(text, /마지막 체온: 38.3°C · 발열/)
  assert.match(text, /마지막 약: 타이레놀 2.5ml/)
  assert.doesNotMatch(buildBabyContext(emptyState(), now, '교정 2주', actual, summary), /체온/)
})
