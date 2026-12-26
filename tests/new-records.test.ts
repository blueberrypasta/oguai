import assert from 'node:assert/strict'
import { test } from 'node:test'
import { careSchema, summarizeCare, type CareEntry } from '../src/lib/care'
import { quickHandler } from '../netlify/functions/quick.mts'
import { applyAssistantRecords } from '../src/lib/assistant-records'
import { buildBabyContext } from '../src/lib/context'
import { averageFeedingGap, babyDay, formatMinutes } from '../src/lib/daily'
import { groupBottleSessions } from '../src/lib/bottleSessions'
import { heightInUnit, heightToCm, isValidHeightEntry, latestHeight } from '../src/lib/heights'
import { phase } from '../src/lib/leaps'
import {
  deleteFoodStockItem, deleteHeightEntry, deleteSleepEntry, deleteSolidEntry, deleteTodoItem,
  emptyProfile, emptyState, isAppState, maxStamp, mergeAppState, replaceState, saveFoodStockItem,
  saveHeightEntry, saveSleepEntry, saveSolidEntry, saveTodoItem, type AppState,
} from '../src/lib/merge'
import { activeSleep, isValidSleepEntry, sleepDayBounds, sleepDurationMin, summarizeSleep, type SleepEntry } from '../src/lib/sleeps'
import { isValidFoodStockItem, isValidSolidEntry, summarizeSolids } from '../src/lib/solids'
import { isValidTodoItem } from '../src/lib/todos'

const time = '2026-12-20T10:00:00Z'
const now = new Date(time)
const at = (value: string) => `2026-12-20T${value}:00Z`
const sleep = {start: at('09:00'), kind: 'nap'} satisfies SleepEntry
const stock = {name: '단호박', unitGrams: 20, count: 4}
const meal = {time, items: [{name: '단호박', grams: 20, firstTry: true, reaction: 'mild' as const}]}
const height = {heightCm: 52, time}
const todo = {text: '기저귀 주문', done: false, created: +now}
const legacy: AppState = {profile: {at: 1, value: {...emptyProfile, name: '아기'}}, checks: {}, diary: {}, chat: {}, chatCleared: 0}
const addAll = (state: AppState) => saveTodoItem(saveSolidEntry(saveFoodStockItem(saveHeightEntry(saveSleepEntry(state, 'sleep', sleep),
  'height', height), 'stock', stock), 'meal', meal), 'todo', todo)
const removeAll = (state: AppState) => deleteTodoItem(deleteSolidEntry(deleteFoodStockItem(deleteHeightEntry(deleteSleepEntry(state, 'sleep'),
  'height'), 'stock'), 'meal'), 'todo')

test('sleep schema validates interval, kind and shortcut provenance', () => {
  assert.ok(isValidSleepEntry({...sleep, source: 'shortcut'}))
  assert.ok(isValidSleepEntry({...sleep, end: time}))
  for (const invalid of [{...sleep, start: 'bad'}, {...sleep, end: sleep.start}, {...sleep, end: at('08:00')},
    {...sleep, end: null}, {...sleep, kind: 'other'}, {...sleep, source: 'other'}, {...sleep, note: 'x'.repeat(2001)}]) {
    assert.equal(isValidSleepEntry(invalid), false)
  }
  assert.equal(sleepDurationMin(sleep, now), 60)
  assert.equal(sleepDurationMin({...sleep, end: at('09:30')}, now), 30)
  assert.equal(sleepDurationMin(sleep, new Date(at('08:00'))), 0)
})

test('sleep summary clips overnight and timers, coalesces overlaps, and measures wake gaps', () => {
  const records: NonNullable<AppState['sleeps']> = {
    overnight: {at: 1, value: {start: '2026-12-19T23:00:00Z', end: at('02:00'), kind: 'night'}},
    overlap: {at: 2, value: {start: at('01:00'), end: at('03:00'), kind: 'nap'}},
    running: {at: 3, value: sleep},
    future: {at: 4, value: {...sleep, start: at('11:00'), end: at('12:00')}},
    deleted: {at: 5, value: null},
  }
  assert.equal(activeSleep(records)?.id, 'running')
  assert.equal(activeSleep(), null)
  assert.deepEqual(summarizeSleep(records, now, 'UTC'), {
    totalMin: 240, awakeMin: 360, napCount: 2, nightCount: 1, lastElapsedMin: 420, averageWakeMin: 360,
  })
  assert.equal(summarizeSleep(records, now, 'UTC', '2026-12-19').totalMin, 60)
  assert.equal(summarizeSleep(records, now, 'UTC', '2026-12-21').totalMin, 0)
})

test('sleep bounds respect 23-hour and 25-hour days and non-integer offsets', () => {
  for (const [day, hours] of [['2026-03-08', 23], ['2026-11-01', 25]] as const) {
    const [start, end] = sleepDayBounds(day, 'America/Los_Angeles')
    assert.equal((end - start) / 3600000, hours)
  }
  assert.equal(new Date(sleepDayBounds('2026-12-20', 'Asia/Kathmandu')[0]).toISOString(), '2026-12-19T18:15:00.000Z')
})

test('solids checks quantities, stock bounds and reactions, and retains unknown amounts', () => {
  assert.ok(isValidFoodStockItem({...stock, count: 0}))
  assert.ok(isValidSolidEntry(meal))
  for (const value of [{...stock, count: -1}, {...stock, count: 1.5}, {...stock, unitGrams: 0}, {...stock, name: ' '}]) {
    assert.equal(isValidFoodStockItem(value), false)
  }
  for (const value of [{...meal, items: []}, {...meal, time: 'bad'}, {...meal, items: [{name: '쌀', grams: Infinity}]},
    {...meal, items: [{name: '쌀', reaction: 'bad'}]}]) assert.equal(isValidSolidEntry(value), false)
  const summary = summarizeSolids([meal, {...meal, items: [{name: '쌀'}, {name: '배', grams: 5.2}]}])
  assert.equal(summary.count, 2)
  assert.equal(summary.totalGrams, 25.2)
  assert.equal(summary.measured, 2)
  assert.equal(summary.items[0].firstTry, true)
})

test('height validation is inclusive and converts inches without losing precision', () => {
  for (const cm of [25, 52, 150]) {
    assert.ok(isValidHeightEntry({...height, heightCm: cm}))
    assert.equal(heightToCm(heightInUnit(cm, 'in'), 'in'), cm)
  }
  assert.equal(heightInUnit(52, 'cm'), 52)
  assert.equal(isValidHeightEntry({...height, heightCm: 150.1}), false)
  assert.equal(isValidHeightEntry({...height, heightCm: 24.9}), false)
  assert.equal(isValidHeightEntry({...height, time: 'bad'}), false)
  assert.equal(latestHeight([height, {...height, heightCm: 53, time: at('11:00')}], now), height)
  assert.equal(latestHeight([], now), null)
})

test('todos require nonempty text, boolean state and valid created timestamp', () => {
  assert.ok(isValidTodoItem(todo))
  for (const value of [{...todo, text: ' '}, {...todo, text: 'x'.repeat(201)}, {...todo, done: 1}, {...todo, created: -1}]) {
    assert.equal(isValidTodoItem(value), false)
  }
  const base = saveTodoItem(emptyState(), 'id', todo)
  const next = saveTodoItem(base, 'id', {...todo, done: true})
  assert.equal(mergeAppState(base, next).todos?.id.value?.done, true)
  assert.equal(saveTodoItem(base, '__proto__', todo), base)
})

test('legacy state validates, and optional collections preserve tombstones and timestamp order', () => {
  assert.ok(isAppState(legacy))
  assert.equal(mergeAppState(legacy, emptyState()).sleeps, undefined)
  const added = addAll(legacy)
  assert.ok(isAppState(added))
  assert.deepEqual(added.profile, legacy.profile)
  assert.equal(maxStamp(added), added.todos?.todo.at)
  assert.deepEqual(mergeAppState(legacy, added), mergeAppState(added, legacy))
  const removed = removeAll(added)
  assert.ok(isAppState(removed))
  const merged = mergeAppState(added, removed)
  assert.deepEqual(merged, mergeAppState(removed, added))
  const overwritten = replaceState(added, legacy)
  const groups = [['sleeps', 'sleep'], ['heights', 'height'], ['foodStock', 'stock'], ['solids', 'meal'], ['todos', 'todo']] as const
  for (const [key, id] of groups) {
    assert.equal(merged[key]?.[id].value, null)
    assert.ok(overwritten[key]?.[id].at && overwritten[key][id].at > maxStamp(added))
    assert.equal(mergeAppState(overwritten, added)[key]?.[id].value, null)
    assert.equal(isAppState({...legacy, [key]: {[id]: {at: 1, value: {}}}}), false)
  }
  assert.ok(isAppState(overwritten))
})

test('mixed bottle components remain editable and count as one feeding for the gap', () => {
  const a: CareEntry = {kind: 'feeding', method: 'formula', time: at('05:00'), amountMl: 30}
  const b: CareEntry = {...a, method: 'pumped', amountMl: 15}
  const c: CareEntry = {...a, time: at('07:00')}
  const groups = groupBottleSessions([c, b, a])
  assert.equal(groups.length, 2)
  assert.deepEqual(groups[0].entries, [b, a])
  assert.match(groups[0].detail ?? '', /45mL/)
  assert.equal(averageFeedingGap([a, b, c]), 120)
  assert.equal(averageFeedingGap([a, b]), null)
  assert.equal(formatMinutes(120), '2시간')
  assert.equal(formatMinutes(125), '2시간 5분')
  assert.equal(formatMinutes(null), '—')
  assert.equal(babyDay({...emptyProfile, birth: '2026-06-01'}, '2026-06-10'), 'D+9')
  assert.equal(babyDay(emptyProfile, '2026-06-10'), null)
})

test('assistant context includes current sleep and latest measured height with legacy care intact', () => {
  const state = addAll(legacy)
  const zonedNow = new Date(2026, 11, 20, 10)
  state.sleeps = {sleep: {at: 1, value: {...sleep, start: new Date(+zonedNow - 3600000).toISOString()}}}
  state.heights = {height: {at: 1, value: {...height, time: zonedNow.toISOString()}}}
  const care = careSchema.parse({kind: 'feeding', method: 'formula', source: 'shortcut', amountMl: 60, time: zonedNow.toISOString()})
  const result = buildBabyContext(state, zonedNow, '', phase(''), summarizeCare([care], zonedNow))
  assert.match(result, /오늘 수면: 60분 · 낮잠 1회/)
  assert.match(result, /최근 키: 52cm/)
  assert.match(result, /젖병 수유 60mL/)
})

test('stopping concurrent offline timers keeps completed entries and ignores a stale stop', async () => {
  const {stopSleepTimers} = await import('../src/lib/merge')
  const first = saveSleepEntry(emptyState(), 'first', {...sleep, start: at('08:00'), note: '기존 메모'})
  const second = saveSleepEntry(emptyState(), 'second', sleep)
  const completed = saveSleepEntry(emptyState(), 'completed', {...sleep, end: at('09:15')})
  const merged = mergeAppState(mergeAppState(first, second), completed)
  assert.equal(stopSleepTimers(merged, now, 'first'), merged)
  const stopped = stopSleepTimers(merged, now, 'second', '깸')
  assert.equal(activeSleep(stopped.sleeps), null)
  assert.equal(stopped.sleeps?.first.value?.note, '기존 메모')
  assert.equal(stopped.sleeps?.second.value?.note, '깸')
  assert.equal(stopped.sleeps?.completed.value?.end, at('09:15'))
})

test('mixed bottle sessions use the latest end and assistant context includes the range',()=>{
  const start=new Date(2026,11,20,9,40)
  const end=new Date(2026,11,20,9,56)
  const formula={kind:'feeding',method:'formula',time:start.toISOString(),endTime:end.toISOString()} as const
  const pumped={kind:'feeding',method:'pumped',time:start.toISOString(),durationMin:7} as const
  const sessions=groupBottleSessions([formula,pumped])
  assert.equal(sessions.length,1)
  assert.equal(sessions[0].endTime,end.toISOString())
  const now=new Date(2026,11,20,10)
  const state={...emptyState(),care:{formula:{at:1,value:formula}}}
  assert.match(buildBabyContext(state,now,'',phase(''),summarizeCare([formula],now)),/09:40~09:56/)
})

test('Gemini validates feeding end edits before changing state',()=>{
  const timeIso=at('09:00'), endTimeIso=at('09:18')
  const logged=applyAssistantRecords(emptyState(),[{action:'log_feeding',method:'breast_left',timeIso,endTimeIso}],0)
  const [id,record]=Object.entries(logged.state.care??{})[0]
  assert.equal(record.value?.kind==='feeding' && record.value.durationMin,18)
  const rejected=applyAssistantRecords(logged.state,[{action:'update_feeding',id,endTimeIso:timeIso}],0)
  assert.equal(rejected.state,logged.state)
  const edited=applyAssistantRecords(logged.state,[{action:'update_feeding',id,endTimeIso:at('09:25')}],0)
  const value=edited.state.care?.[id].value
  assert.equal(value?.kind==='feeding' && value.durationMin,25)
})

test('Quick API normalizes feeding ends and rejects invalid ranges before writing',async()=>{
  let state=emptyState(), writes=0
  const handler=quickHandler({
    resolve:async()=> ['parent','example.test'].join(String.fromCharCode(64)),
    now:()=>now,
    read:async()=>null,
    update:async(_email,update)=>{
      writes++
      state=update(state)
      return {data:state,updatedAt:now.toISOString(),timeZone:'UTC'}
    },
  })
  const send=(endTime:string)=>handler(new Request('https://example.test/api/quick',{
    method:'POST',headers:{Authorization:`Bearer agk_${'a'.repeat(43)}`},
    body:JSON.stringify({kind:'feeding',method:'breast_right',time:at('09:30'),endTime}),
  }))
  assert.equal((await send(at('09:00'))).status,400)
  assert.equal(writes,0)
  assert.equal((await send(at('09:42'))).status,200)
  assert.equal(writes,1)
  const value=Object.values(state.care??{})[0].value
  assert.equal(value?.kind==='feeding' && value.durationMin,12)
})
