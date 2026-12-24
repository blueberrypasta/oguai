import { vaccineSchema, type VaccineEntry } from './vaccines'
import { activeSleep, isValidSleepEntry, type SleepEntry } from './sleeps'
import { isValidHeightEntry, type HeightEntry } from './heights'
import { isValidSolidEntry, isValidFoodStockItem, type SolidEntry, type FoodStockItem } from './solids'
import { isValidTodoItem, type TodoItem } from './todos'
import { isValidTempEntry, type TempEntry } from './temps'
import { careSchema, storedTimeZone, type CareEntry } from './care'
import { isValidFormulaRef, type FormulaRef } from './formula'
import { validDate } from './leaps'
import { isValidPumpEntry, type PumpEntry } from './pumps'
import {
  isValidWeightEntry,
  LEGACY_WEIGHT_ID,
  localStartOfDayISO,
  type WeightEntry,
} from './weights'
export const diaryTypes = ['스토리','사진','징후','능력','좋아하는 장난감','수면 일정'] as const
export type DiaryType = typeof diaryTypes[number]
export type Profile = { name:string; due:string; birth:string; birthTime?:string; photo:string; timeZone?:string; formulaRef?:FormulaRef; formulaEligible?:boolean }
export type Diary = { type:DiaryType; leap:number; title:string; text:string; photo:string; created:number; source?:Exclude<CareEntry['source'], 'shortcut'> }
export type Message = { role:'user'|'model'; text:string; created:number; records?:{id:string;kind:'care'|'diary';label:string}[] }
export type RecordValue<T> = { at:number; value:T|null }
export type AppState = {
  care?:Record<string,RecordValue<CareEntry>>;
  weights?:Record<string,RecordValue<WeightEntry>>;
  pumps?:Record<string,RecordValue<PumpEntry>>;
  sleeps?:Record<string,RecordValue<SleepEntry>>;
  heights?:Record<string,RecordValue<HeightEntry>>;
  solids?:Record<string,RecordValue<SolidEntry>>;
  foodStock?:Record<string,RecordValue<FoodStockItem>>;
  todos?:Record<string,RecordValue<TodoItem>>;
  vaccines?:Record<string,RecordValue<VaccineEntry>>;
  temps?:Record<string,RecordValue<TempEntry>>;
  profile:RecordValue<Profile>; checks:Record<string,RecordValue<boolean>>;
  diary:Record<string,RecordValue<Diary>>; chat:Record<string,RecordValue<Message>>; chatCleared:number
}
export const emptyProfile:Profile = {name:'',due:'',birth:'',birthTime:'',photo:''}
export const emptyState = ():AppState => ({profile:{at:0,value:null}, checks:{},care:{},weights:{},pumps:{},diary:{},chat:{},chatCleared:0})
export const maxStamp = (state:AppState) => Math.max(state.profile.at,state.chatCleared,
  ...Object.values(state.sleeps??{}).map(x=>x.at),
  ...Object.values(state.heights??{}).map(x=>x.at),
  ...Object.values(state.solids??{}).map(x=>x.at),
  ...Object.values(state.foodStock??{}).map(x=>x.at),
  ...Object.values(state.todos??{}).map(x=>x.at),
  ...Object.values(state.vaccines??{}).map(x=>x.at),
  ...Object.values(state.temps??{}).map(x=>x.at),
  ...Object.values(state.care??{}).map(x=>x.at),...Object.values(state.weights??{}).map(x=>x.at),...Object.values(state.pumps??{}).map(x=>x.at),...Object.values(state.checks).map(x=>x.at),...Object.values(state.diary).map(x=>x.at),...Object.values(state.chat).map(x=>x.at))
export const nextStamp = (state:AppState) => Math.max(Date.now(),maxStamp(state)+1)
/** Materializes legacy profile.formulaRef as a deterministic first entry in state.weights once. */
export function migrateLegacyWeights(state:AppState):AppState {
  const ref = state.profile.value?.formulaRef
  const existingWeights = state.weights ?? {}
  if (!isValidFormulaRef(ref) || Object.hasOwn(existingWeights, LEGACY_WEIGHT_ID)) {
    return state
  }
  const time = localStartOfDayISO(ref.measuredOn)
  if (!time) return state
  return {
    ...state,
    weights: {
      ...existingWeights,
      [LEGACY_WEIGHT_ID]: { at: 0, value: { weightKg: ref.weightKg, time } },
    },
  }
}
/** Saves or updates a dated weight measurement using nextStamp. */
export function saveWeightEntry(state:AppState, id:string, entry:WeightEntry):AppState {
  if (!/^[a-z0-9-]{1,80}$/i.test(id) || !isValidWeightEntry(entry)) return state
  const base = migrateLegacyWeights(state)
  const stamp = nextStamp(base)
  return {
    ...base,
    weights: {
      ...(base.weights ?? {}),
      [id]: { at: stamp, value: entry },
    },
  }
}
/** Marks a weight entry deleted with a tombstone and prevents legacy formulaRef resurrection. */
export function deleteWeightEntry(state:AppState, id:string):AppState {
  const base = migrateLegacyWeights(state)
  if (!Object.hasOwn(base.weights ?? {}, id)) return base
  const stamp = nextStamp(base)
  const nextWeights = {
    ...(base.weights ?? {}),
    [id]: { at: stamp, value: null },
  }
  if (id === LEGACY_WEIGHT_ID && base.profile.value?.formulaRef) {
    const { formulaRef, ...rest } = base.profile.value
    const preservedEligible = rest.formulaEligible ?? formulaRef.eligible
    return {
      ...base,
      weights: nextWeights,
      profile: {
        at: stamp,
        value: { ...rest, formulaEligible: preservedEligible },
      },
    }
  }
  return {
    ...base,
    weights: nextWeights,
  }
}
/** Saves or updates a breast pump session using nextStamp. */
export function savePumpEntry(state:AppState, id:string, entry:PumpEntry):AppState {
  if (!/^[a-z0-9-]{1,80}$/i.test(id) || !isValidPumpEntry(entry)) return state
  const stamp = nextStamp(state)
  return {
    ...state,
    pumps: {
      ...(state.pumps ?? {}),
      [id]: { at: stamp, value: entry },
    },
  }
}
/** Marks a breast pump session deleted with a tombstone so deletion survives sync and merge. */
export function deletePumpEntry(state:AppState, id:string):AppState {
  if (!Object.hasOwn(state.pumps ?? {}, id)) return state
  const stamp = nextStamp(state)
  return {
    ...state,
    pumps: {
      ...(state.pumps ?? {}),
      [id]: { at: stamp, value: null },
    },
  }
}
/** Updates explicit AAP formula eligibility independently from weight measurements. */
export function applyFormulaEligibility(state:AppState, eligible:boolean):AppState {
  const base = migrateLegacyWeights(state)
  const prevProfile = base.profile.value ?? emptyProfile
  return {
    ...base,
    profile: {
      at: nextStamp(base),
      value: { ...prevProfile, formulaEligible: eligible },
    },
  }
}
/** Updates or clears profile.formulaRef using nextStamp while preserving all other profile fields. */
export function applyFormulaRef(state:AppState, formulaRef:FormulaRef|null):AppState {
  if (formulaRef !== null && !isValidFormulaRef(formulaRef)) return state
  const base = state.profile.value ?? emptyProfile
  const { formulaRef: _removed, ...rest } = base
  const value:Profile = formulaRef ? { ...rest, formulaRef } : rest
  return { ...state, profile: { at: nextStamp(state), value } }
}
function winner<T>(a:RecordValue<T>, b:RecordValue<T>) {
  if (a.at !== b.at) return a.at > b.at ? a : b
  if (a.value === null || b.value === null) return a.value === null ? a : b
  return JSON.stringify(a.value) >= JSON.stringify(b.value) ? a : b
}
function mergeMap<T>(a:Record<string,RecordValue<T>>,b:Record<string,RecordValue<T>>) {
  return Object.fromEntries([...new Set([...Object.keys(a),...Object.keys(b)])].sort().map(key=>
    [key,Object.hasOwn(a,key) && Object.hasOwn(b,key) ? winner(a[key],b[key]) : Object.hasOwn(a,key) ? a[key] : b[key]]))
}
export function mergeAppState(a:AppState,b:AppState):AppState {
  const aHasLegacy = Object.hasOwn(a.weights ?? {}, LEGACY_WEIGHT_ID)
  const bHasLegacy = Object.hasOwn(b.weights ?? {}, LEGACY_WEIGHT_ID)
  const ma = !aHasLegacy && bHasLegacy ? migrateLegacyWeights(a) : a
  const mb = !bHasLegacy && aHasLegacy ? migrateLegacyWeights(b) : b
  const chatCleared = Math.max(ma.chatCleared,mb.chatCleared)
  return migrateLegacyWeights({
    care:mergeMap(ma.care??{},mb.care??{}),
    weights:mergeMap(ma.weights??{},mb.weights??{}),
    pumps:mergeMap(ma.pumps??{},mb.pumps??{}),
    ...((ma.sleeps || mb.sleeps) && {sleeps:mergeMap(ma.sleeps??{},mb.sleeps??{})}),
    ...((ma.heights || mb.heights) && {heights:mergeMap(ma.heights??{},mb.heights??{})}),
    ...((ma.solids || mb.solids) && {solids:mergeMap(ma.solids??{},mb.solids??{})}),
    ...((ma.foodStock || mb.foodStock) && {foodStock:mergeMap(ma.foodStock??{},mb.foodStock??{})}),
    ...((ma.todos || mb.todos) && {todos:mergeMap(ma.todos??{},mb.todos??{})}),
    ...((ma.vaccines || mb.vaccines) && {vaccines:mergeMap(ma.vaccines??{},mb.vaccines??{})}),
    ...((ma.temps || mb.temps) && {temps:mergeMap(ma.temps??{},mb.temps??{})}),
    profile:winner(ma.profile,mb.profile),
    checks:mergeMap(ma.checks,mb.checks),
    diary:mergeMap(ma.diary,mb.diary),
    chat:Object.fromEntries(Object.entries(mergeMap(ma.chat,mb.chat)).filter(([,record])=>record.at>chatCleared)),
    chatCleared,
  })
}
export function replaceState(current:AppState,incoming:AppState):AppState {
  const migratedIncoming = migrateLegacyWeights(incoming)
  const at = Math.max(nextStamp(current),nextStamp(migratedIncoming))
  function overwrite<T>(oldMap:Record<string,RecordValue<T>>,newMap:Record<string,RecordValue<T>>,stamp:number) {
    return Object.fromEntries([...new Set([...Object.keys(oldMap),...Object.keys(newMap)])].map(id=>[id,{at:stamp,value:newMap[id]?.value??null}]))
  }
  return {
    care:overwrite(current.care??{},migratedIncoming.care??{},at),
    weights:overwrite(current.weights??{},migratedIncoming.weights??{},at),
    pumps:overwrite(current.pumps??{},migratedIncoming.pumps??{},at),
    ...((current.sleeps || migratedIncoming.sleeps) && {sleeps:overwrite(current.sleeps??{},migratedIncoming.sleeps??{},at)}),
    ...((current.heights || migratedIncoming.heights) && {heights:overwrite(current.heights??{},migratedIncoming.heights??{},at)}),
    ...((current.solids || migratedIncoming.solids) && {solids:overwrite(current.solids??{},migratedIncoming.solids??{},at)}),
    ...((current.foodStock || migratedIncoming.foodStock) && {foodStock:overwrite(current.foodStock??{},migratedIncoming.foodStock??{},at)}),
    ...((current.todos || migratedIncoming.todos) && {todos:overwrite(current.todos??{},migratedIncoming.todos??{},at)}),
    ...((current.vaccines || migratedIncoming.vaccines) && {vaccines:overwrite(current.vaccines??{},migratedIncoming.vaccines??{},at)}),
    ...((current.temps || migratedIncoming.temps) && {temps:overwrite(current.temps??{},migratedIncoming.temps??{},at)}),
    profile:{at,value:migratedIncoming.profile.value},
    checks:overwrite(current.checks,migratedIncoming.checks,at),
    diary:overwrite(current.diary,migratedIncoming.diary,at),
    chat:overwrite({},migratedIncoming.chat,at+1),
    chatCleared:at,
  }
}
export function liveEntries<T>(map:Record<string,RecordValue<T>>):[string,T][] {
  return Object.entries(map).flatMap(([id,{value}])=>value===null?[]:[[id,value]])
}
const object = (x:unknown): x is Record<string,unknown> => x!==null && typeof x==='object' && !Array.isArray(x)
const string = (x:unknown,n:number):x is string => typeof x==='string' && x.length<=n
const stamp = (x:unknown):x is number => Number.isSafeInteger(x) && Number(x)>=0 && Number(x)<=Date.now()+86400000
const date = (x:unknown) => typeof x==='string' && (x==='' || validDate(x))
const birthTime = (x:unknown) => x===undefined || x==='' ||
  (typeof x==='string' && x.length===5 && /^([01]\d|2[0-3]):[0-5]\d$/.test(x))
const photo = (x:unknown) => string(x,420000) && (x==='' || /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(x))
const record = (x:unknown,of:(value:unknown)=>boolean) => object(x) && stamp(x.at) && (x.value===null || of(x.value))
const map = (x:unknown,of:(value:unknown)=>boolean) => object(x) && Object.keys(x).length<=4000 &&
  Object.entries(x).every(([id,v])=>/^[a-z0-9-]{1,80}$/i.test(id) && record(v,of))
export const syncMaxBytes = 5_000_000
export function syncPayloadTooLarge(value: unknown, serialized?: string) {
  const raw = serialized ?? JSON.stringify(value)
  return new TextEncoder().encode(raw).byteLength > syncMaxBytes
}
export function isAppState(x:unknown):x is AppState {
  return object(x) && stamp(x.chatCleared) &&
    record(x.profile,p=>object(p) && string(p.name,60) && date(p.due) && date(p.birth) && birthTime(p.birthTime) && photo(p.photo) && (p.timeZone===undefined||storedTimeZone.safeParse(p.timeZone).success) && (p.formulaRef===undefined||isValidFormulaRef(p.formulaRef)) && (p.formulaEligible===undefined||typeof p.formulaEligible==='boolean')) &&
    (x.care===undefined||map(x.care,v=>careSchema.safeParse(v).success)) &&
    (x.weights===undefined||map(x.weights,v=>isValidWeightEntry(v))) &&
    (x.pumps===undefined||map(x.pumps,v=>isValidPumpEntry(v))) &&
    (x.sleeps===undefined||map(x.sleeps,isValidSleepEntry)) &&
    (x.heights===undefined||map(x.heights,isValidHeightEntry)) &&
    (x.solids===undefined||map(x.solids,isValidSolidEntry)) &&
    (x.foodStock===undefined||map(x.foodStock,isValidFoodStockItem)) &&
    (x.todos===undefined||map(x.todos,isValidTodoItem)) &&
    (x.vaccines===undefined||(map(x.vaccines,v=>vaccineSchema.safeParse(v).success) &&
      Object.entries(x.vaccines as NonNullable<AppState['vaccines']>).every(([id, {value}]) =>
        value === null || (value.scheduleId?.trim() === id || (value.scheduleId === undefined && /^custom-[a-z0-9-]+$/i.test(id)))))) &&
    (x.temps===undefined||map(x.temps,isValidTempEntry)) &&
    map(x.checks,v=>typeof v==='boolean') &&
    map(x.diary,v=>object(v) && diaryTypes.includes(v.type as DiaryType) && Number.isInteger(v.leap) && Number(v.leap)>=0 &&
      Number(v.leap)<=10 && string(v.title,100) && string(v.text,8000) && photo(v.photo) && stamp(v.created) && (v.source===undefined||v.source==='app'||v.source==='gemini'||v.source==='mcp')) &&
    map(x.chat,v=>object(v) && (v.role==='user'||v.role==='model') && string(v.text,16000) && stamp(v.created) && (v.records===undefined || (v.role==='model' &&
      Array.isArray(v.records) && v.records.length<=10 && v.records.every(r=>object(r) &&
        typeof r.id==='string' && /^[a-z0-9-]{1,80}$/i.test(r.id) && (r.kind==='care'||r.kind==='diary') && string(r.label,100)))))
}

function writeRecord<T>(state: AppState, map: Record<string, RecordValue<T>> | undefined, id: string, value: T | null) {
  return {...map, [id]: {at: nextStamp(state), value}}
}
const validRecordId = (id: string) => /^[a-z0-9-]{1,80}$/i.test(id)

export function saveSleepEntry(state: AppState, id: string, entry: SleepEntry): AppState {
  if (!validRecordId(id) || !isValidSleepEntry(entry)) return state
  return {...state, sleeps: writeRecord(state, state.sleeps, id, entry)}
}
export function deleteSleepEntry(state: AppState, id: string): AppState {
  if (!Object.hasOwn(state.sleeps ?? {}, id)) return state
  return {...state, sleeps: writeRecord(state, state.sleeps, id, null)}
}

export function saveHeightEntry(state: AppState, id: string, entry: HeightEntry): AppState {
  if (!validRecordId(id) || !isValidHeightEntry(entry)) return state
  return {...state, heights: writeRecord(state, state.heights, id, entry)}
}
export function deleteHeightEntry(state: AppState, id: string): AppState {
  if (!Object.hasOwn(state.heights ?? {}, id)) return state
  return {...state, heights: writeRecord(state, state.heights, id, null)}
}

export function saveSolidEntry(state: AppState, id: string, entry: SolidEntry): AppState {
  if (!validRecordId(id) || !isValidSolidEntry(entry)) return state
  return {...state, solids: writeRecord(state, state.solids, id, entry)}
}
export function deleteSolidEntry(state: AppState, id: string): AppState {
  if (!Object.hasOwn(state.solids ?? {}, id)) return state
  return {...state, solids: writeRecord(state, state.solids, id, null)}
}

export function saveFoodStockItem(state: AppState, id: string, entry: FoodStockItem): AppState {
  if (!validRecordId(id) || !isValidFoodStockItem(entry)) return state
  return {...state, foodStock: writeRecord(state, state.foodStock, id, entry)}
}
export function deleteFoodStockItem(state: AppState, id: string): AppState {
  if (!Object.hasOwn(state.foodStock ?? {}, id)) return state
  return {...state, foodStock: writeRecord(state, state.foodStock, id, null)}
}

export function saveTodoItem(state: AppState, id: string, entry: TodoItem): AppState {
  if (!validRecordId(id) || !isValidTodoItem(entry)) return state
  return {...state, todos: writeRecord(state, state.todos, id, entry)}
}
export function deleteTodoItem(state: AppState, id: string): AppState {
  if (!Object.hasOwn(state.todos ?? {}, id)) return state
  return {...state, todos: writeRecord(state, state.todos, id, null)}
}

export function saveTempEntry(state: AppState, id: string, entry: TempEntry): AppState {
  if (!validRecordId(id) || !isValidTempEntry(entry)) return state
  return {...state, temps: writeRecord(state, state.temps, id, entry)}
}
export function deleteTempEntry(state: AppState, id: string): AppState {
  if (!Object.hasOwn(state.temps ?? {}, id)) return state
  return {...state, temps: writeRecord(state, state.temps, id, null)}
}

/** Stop any overlapping timers created by concurrent offline starts. */
export function stopSleepTimers(state: AppState, now: Date, expectedId: string, note?: string): AppState {
  const running = activeSleep(state.sleeps)
  if (running?.id !== expectedId || +now <= Date.parse(running.entry.start)) return state
  const end = now.toISOString()
  return liveEntries(state.sleeps ?? {}).reduce((next, [id, entry]) => {
    if (entry.end) return next
    return saveSleepEntry(next, id, {...entry, end, note: id === expectedId ? note ?? entry.note : entry.note})
  }, state)
}

export function saveVaccineEntry(state: AppState, id: string, entry: VaccineEntry): AppState {
  const parsed = vaccineSchema.safeParse(entry)
  if (!validRecordId(id) || !parsed.success) return state
  const { scheduleId } = parsed.data
  if (scheduleId === undefined ? !/^custom-[a-z0-9-]+$/i.test(id) : scheduleId !== id) return state
  return {...state, vaccines: writeRecord(state, state.vaccines, id, parsed.data)}
}

export function deleteVaccineEntry(state: AppState, id: string): AppState {
  if (!validRecordId(id) || !Object.hasOwn(state.vaccines ?? {}, id)) return state
  return {...state, vaccines: writeRecord(state, state.vaccines, id, null)}
}
