import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultVaccineRegion, vaccineSchedules } from '../src/data/vaccines'
import { summarizeCare } from '../src/lib/care'
import { buildBabyContext } from '../src/lib/context'
import { phase } from '../src/lib/leaps'
import { deleteVaccineEntry, emptyState, isAppState, maxStamp, mergeAppState, replaceState, saveVaccineEntry } from '../src/lib/merge'
import { addMonthsISO, babyAgeLabel, babyVaccineAnchorIndex, daysUntilISO, defaultOpenVaccineStageId, expectedVaccineDate, isValidVaccineEntry, overdueBeforeStageCount, summarizeVaccines, vaccineSchema, type VaccineEntry } from '../src/lib/vaccines'

const entry: VaccineEntry = {scheduleId: 'us-2m-dtap-1', name: 'DTaP 1차', date: '2026-12-20', clinic: '소아과', note: '관찰'}
const id = 'us-2m-dtap-1'
const profile = {birth: '2026-10-31', due: '2026-11-04'}
const custom: VaccineEntry = {name: '추가 접종', date: '2026-12-21'}

test('strict vaccine schema validates dates, required fields, lengths and trims text', () => {
  assert.equal(isValidVaccineEntry(entry), true)
  assert.equal(isValidVaccineEntry(custom), true)
  assert.deepEqual(vaccineSchema.parse({...entry, name: '  DTaP 1차 ', note: ' 관찰 '}), entry)
  for (const invalid of [null, {}, {date: entry.date}, {name: entry.name}, {...entry, date: '2026-02-29'},
    {...entry, date: '2026-2-01'}, {...entry, date: '2026-12-20T00:00:00Z'}, {...entry, unknown: 1},
    {...entry, name: '  '}, {...entry, name: 'x'.repeat(81)}, {...entry, clinic: ''}, {...entry, note: 'x'.repeat(2001)},
    {...entry, scheduleId: 'x'.repeat(61)}, {...entry, dose: 'x'.repeat(41)}, {...entry, lot: 'x'.repeat(61)}]) {
    assert.equal(isValidVaccineEntry(invalid), false, JSON.stringify(invalid))
  }
})

test('vaccine writes enforce safe deterministic keys and include stamps and tombstones in merges', () => {
  const empty = emptyState()
  assert.equal(isAppState(empty), true)
  assert.equal(saveVaccineEntry(empty, 'bad_id', entry), empty)
  assert.equal(saveVaccineEntry(empty, 'kr-2m-dtap-1', entry), empty)
  assert.equal(saveVaccineEntry(empty, 'other', custom), empty)
  assert.equal(deleteVaccineEntry(empty, id), empty)
  const saved = saveVaccineEntry(empty, id, {...entry, clinic: ' 소아과 '})
  assert.deepEqual(saved.vaccines?.[id]?.value, entry)
  assert.equal(isAppState(saved), true)
  assert.equal(maxStamp(saved), saved.vaccines?.[id]?.at)
  assert.equal(isAppState({...saved, vaccines: {[id]: {at: -1, value: entry}}}), false)
  assert.equal(isAppState({...saved, vaccines: {'different': {at: 1, value: entry}}}), false)
  assert.equal(isAppState({...saved, vaccines: {'bad_id': {at: 1, value: null}}}), false)
  const edited = saveVaccineEntry(saved, id, {...entry, lot: 'A123'})
  const removed = deleteVaccineEntry(edited, id)
  assert.ok(maxStamp(removed) > maxStamp(edited))
  assert.equal(isAppState(removed), true)
  assert.equal(mergeAppState(saved, edited).vaccines?.[id]?.value?.lot, 'A123')
  assert.equal(mergeAppState(removed, edited).vaccines?.[id]?.value, null)
  assert.deepEqual(mergeAppState(edited, removed), mergeAppState(removed, edited))
  assert.equal(mergeAppState(empty, empty).vaccines, undefined)
  const withCustom = saveVaccineEntry(empty, 'custom-8b98a4f5-2b0f-4528-9958-6672899d96a4', custom)
  assert.equal(isAppState(withCustom), true)
  assert.equal(Object.keys(mergeAppState(saved, withCustom).vaccines ?? {}).length, 2)
})

test('replacement retains incoming vaccinations and tombstones missing old records', () => {
  const empty = emptyState()
  const saved = saveVaccineEntry(empty, id, entry)
  const incoming = saveVaccineEntry(empty, 'custom-first', custom)
  const replaced = replaceState(saved, incoming)
  assert.equal(isAppState(replaced), true)
  assert.equal(replaced.vaccines?.[id]?.value, null)
  assert.deepEqual(replaced.vaccines?.['custom-first']?.value, custom)
  assert.equal(mergeAppState(saved, replaced).vaccines?.[id]?.value, null)
  assert.equal(replaceState(saved, empty).vaccines?.[id]?.value, null)
  assert.equal(replaceState(empty, empty).vaccines, undefined)
})

test('calendar months clamp month ends in UTC and prefer birth over due date', () => {
  assert.equal(addMonthsISO('2027-01-31', 1), '2027-02-28')
  assert.equal(addMonthsISO('2028-01-31', 1), '2028-02-29')
  assert.equal(addMonthsISO('2028-03-31', -1), '2028-02-29')
  assert.equal(addMonthsISO('2026-12-31', 2), '2027-02-28')
  assert.equal(addMonthsISO('2028-02-29', 12), '2029-02-28')
  assert.equal(expectedVaccineDate(profile, 1), '2026-11-30')
  assert.equal(expectedVaccineDate({...profile, birth: '2026-02-30'}, 1), '2026-12-04')
  assert.equal(expectedVaccineDate({birth: '', due: ''}, 2), null)
  assert.equal(defaultVaccineRegion('America/Los_Angeles'), 'us')
  assert.equal(defaultVaccineRegion('Asia/Seoul'), 'kr')
})

for (const region of ['us', 'kr'] as const) {
  test(`${region} schedule has stable ids, age-based initial selection and separate progress counts`, () => {
    const stages = vaccineSchedules[region]
    assert.deepEqual(stages.map(stage => stage.months), [0, 1, 2, 4, 6, 12, 15, 18])
    const all = stages.flatMap(stage => stage.items)
    assert.equal(new Set(all.map(item => item.id)).size, all.length)
    assert.ok(all.every(item => /^[a-z0-9-]{1,60}$/.test(item.id)))
    assert.equal(defaultOpenVaccineStageId(region, profile, {}, '2026-12-31'), `${region}-2m`)
    assert.equal(defaultOpenVaccineStageId(region, profile, {}, '2026-10-01'), `${region}-0m`)
    assert.equal(defaultOpenVaccineStageId(region, {birth: '', due: ''}, {}, '2026-12-31'), `${region}-0m`)
    const recordFor = (scheduleId: string): VaccineEntry => ({...entry, scheduleId})
    const required = all.filter(item => !item.optional)
    const optional = all.find(item => item.optional)!
    const allRequired = Object.fromEntries(required.map(item => [item.id, recordFor(item.id)]))
    assert.equal(required.length, region === 'us' ? 23 : 27)
    assert.deepEqual(summarizeVaccines(region, {...allRequired, [optional.id]: recordFor(optional.id), 'custom-one': custom}), {
      requiredTotal: required.length, requiredDone: required.length, optionalDone: 1, customCount: 1, nextStage: null,
    })
    assert.equal(defaultOpenVaccineStageId(region, profile, allRequired, '2026-12-31'), `${region}-2m`)
    assert.equal(summarizeVaccines(region, {[id]: entry}).requiredDone, region === 'us' ? 1 : 0)
    assert.equal(summarizeVaccines(region, {}).nextStage?.id, `${region}-0m`)
    const atTwoMonths = Object.fromEntries(stages[2].items.map(item => [item.id, recordFor(item.id)]))
    assert.equal(defaultOpenVaccineStageId(region, profile, atTwoMonths, '2026-12-31'), `${region}-4m`)
    assert.equal(defaultOpenVaccineStageId(region, profile, atTwoMonths, '2030-01-01'), `${region}-18m`)
  })
}

test('AI context summarizes live vaccine entries in date order without clinic, lot or notes', () => {
  const now = new Date(2026, 11, 22)
  const context = (state: ReturnType<typeof emptyState>) => buildBabyContext(state, now, '', phase(''), summarizeCare([], now))
  const initial = emptyState()
  assert.doesNotMatch(context(initial), /예방접종 기록/)
  const saved = saveVaccineEntry(saveVaccineEntry(initial, 'custom-first', custom), id, {...entry, lot: 'ABC123'})
  assert.match(context(saved), /예방접종 기록: 2건 \(최근: 추가 접종 · 2026-12-21\)/)
  assert.doesNotMatch(context(saved), /소아과|관찰|ABC123/)
  assert.match(context(deleteVaccineEntry(saved, 'custom-first')), /예방접종 기록: 1건 \(최근: DTaP 1차 · 2026-12-20\)/)
})

test('baby age prefers birth and uses clamped calendar anniversaries from 60 days', () => {
  assert.equal(babyAgeLabel(profile, '2026-12-29'), '생후 59일')
  assert.equal(babyAgeLabel(profile, '2026-12-30'), '생후 1개월 30일')
  assert.equal(babyAgeLabel(profile, '2026-12-31'), '생후 2개월 0일')
  assert.equal(babyAgeLabel({birth: '', due: '2026-11-04'}, '2026-11-01'), '출생 예정 D-3')
  assert.equal(babyAgeLabel({birth: '2026-02-30', due: '2026-11-04'}, '2026-11-04'), '생후 0일')
  assert.equal(babyAgeLabel({birth: '', due: ''}, '2026-11-04'), null)
})

test('D-day counts calendar days with positive, same-day and past results', () => {
  assert.equal(daysUntilISO('2024-03-01', '2024-02-28'), 2)
  assert.equal(daysUntilISO('2026-03-08', '2026-03-08'), 0)
  assert.equal(daysUntilISO('2026-03-07', '2026-03-09'), -2)
})

test('baby vaccine anchors use the selected schedule and skip completed stages', () => {
  for (const region of ['us', 'kr'] as const) {
    const stage = vaccineSchedules[region][2]
    const finished = Object.fromEntries(stage.items.filter(item => !item.optional).map(item => [item.id, entry]))
    assert.equal(babyVaccineAnchorIndex(region, profile, {}, '2026-10-01'), 0)
    assert.equal(babyVaccineAnchorIndex(region, profile, {}, '2026-12-31'), 2)
    assert.equal(babyVaccineAnchorIndex(region, profile, finished, '2026-12-31'), 3)
    assert.equal(babyVaccineAnchorIndex(region, profile, {}, '2030-01-01'), vaccineSchedules[region].length - 1)
  }
})

test('earlier incomplete count excludes optional, current, future and custom items', () => {
  for (const region of ['us', 'kr'] as const) {
    const stages = vaccineSchedules[region]
    const anchor = 3
    const prior = stages.slice(0, anchor).flatMap(stage => stage.items)
    const required = prior.filter(item => !item.optional)
    const done = required[0]
    const records = Object.fromEntries([
      ...prior.filter(item => item.optional).map(item => [item.id, entry]),
      ...stages.slice(anchor).flatMap(stage => stage.items.map(item => [item.id, entry])),
      [done.id, entry],
      ['custom-one', custom],
    ])
    assert.equal(overdueBeforeStageCount(region, 0, records), 0)
    assert.equal(overdueBeforeStageCount(region, anchor, records), required.length - 1)
  }
})
