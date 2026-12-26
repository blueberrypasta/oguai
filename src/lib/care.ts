import { z } from 'zod'
import { todayISO, validDate } from './leaps'

export const feedingLabels = {breast_left:'모유 좌',breast_right:'모유 우',breast_both:'모유 양쪽',formula:'분유',pumped:'유축유'} as const
export const diaperLabels = {pee:'소변',poop:'대변',both:'둘 다'} as const
export const urineColorLabels = {
  clear:'투명',
  pale_yellow:'연노랑',
  yellow:'진노랑',
  pink:'분홍빛',
  red:'붉은빛',
  dark:'진갈색',
  other:'기타',
} as const
export const urineColorSwatches: Record<keyof typeof urineColorLabels, string> = {
  clear:'#eef4f6',
  pale_yellow:'#f6eb99',
  yellow:'#e0b22d',
  pink:'#e88c8c',
  red:'#c94038',
  dark:'#8d5b24',
  other:'#9aa39e',
}
export const colorLabels = {
  yellow:'노란색',
  green:'녹색',
  brown:'갈색',
  meconium:'태변',
  black:'검은색',
  red:'붉은색',
  pale:'회백색',
  other:'기타',
} as const
export const colorSwatches: Record<keyof typeof colorLabels, string> = {
  yellow:'#e5b82e',
  green:'#4c8c57',
  brown:'#7d5333',
  meconium:'#252b21',
  black:'#1c1c1e',
  red:'#c94038',
  pale:'#e5e2d8',
  other:'#9aa39e',
}
export type UrineColor = keyof typeof urineColorLabels
export type StoolColor = keyof typeof colorLabels
export const sourceLabels = {app:'앱',gemini:'Gemini',mcp:'MCP',shortcut:'단축어'} as const
export const maxCarePhotoLength = 420_000
export const carePhotoRegex = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/
export const carePhoto = z.string().max(maxCarePhotoLength).regex(carePhotoRegex).optional()
export const isoTime = z.iso.datetime({offset:true}).refine(value=>Number.isFinite(Date.parse(value)))
export const feedingFields = {
  method:z.enum(Object.keys(feedingLabels) as (keyof typeof feedingLabels)[]),
  amountMl:z.number().positive().max(2000).optional(),
  durationMin:z.number().positive().max(1440).optional(),
  endTime:isoTime.optional(),
}
export const diaperFields = {
  diaperType:z.enum(Object.keys(diaperLabels) as (keyof typeof diaperLabels)[]),
  urineColor:z.enum(Object.keys(urineColorLabels) as (keyof typeof urineColorLabels)[]).optional(),
  color:z.enum(Object.keys(colorLabels) as (keyof typeof colorLabels)[]).optional(),
}
export const careNote = z.string().trim().max(2000).optional()
const common = {time:isoTime,note:careNote,source:z.enum(Object.keys(sourceLabels) as (keyof typeof sourceLabels)[]).optional()}
export const careSchema = z.discriminatedUnion('kind',[
  z.object({kind:z.literal('feeding'),...common,...feedingFields}).superRefine((entry,ctx)=>{
    if (entry.endTime === undefined || validFeedingEndMs(entry.time,entry.endTime) !== null) return
    const message = Date.parse(entry.endTime) <= Date.parse(entry.time)
      ? '종료 시각은 시작 시각보다 늦어야 해요.'
      : '수유 시작과 종료 사이가 24시간 이내여야 해요.'
    ctx.addIssue({code:'custom',path:['endTime'],message})
  }),
  z.object({kind:z.literal('diaper'),...common,...diaperFields,photo:carePhoto}),
])
export type CareEntry = z.infer<typeof careSchema>
const maxFeedingMs = 1440 * 60_000

function validFeedingEndMs(time: string, endTime: string): number | null {
  const startMs = Date.parse(time), endMs = Date.parse(endTime)
  return endMs > startMs && endMs - startMs <= maxFeedingMs ? endMs : null
}

function positiveDuration(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value > 0
}

export function feedingEndMs(entry: CareEntry): number | null {
  if (entry.kind !== 'feeding') return null
  const startMs = Date.parse(entry.time)
  if (!Number.isFinite(startMs)) return null
  const endMs = entry.endTime ? validFeedingEndMs(entry.time,entry.endTime) : null
  if (endMs !== null) return endMs
  return positiveDuration(entry.durationMin) ? startMs + Math.round(entry.durationMin * 60_000) : null
}

type FeedingTimes = { time: string; endTime?: string; durationMin?: number }

function durationFromEnd({time,endTime}: FeedingTimes): number | undefined {
  const endMs = endTime ? validFeedingEndMs(time,endTime) : null
  if (endMs === null) return undefined
  const minutes = Math.round((endMs - Date.parse(time)) / 6000) / 10
  return minutes > 0 ? minutes : undefined
}

export function feedingDurationMin(entry: Extract<CareEntry,{kind:'feeding'}>): number | undefined {
  return positiveDuration(entry.durationMin) ? entry.durationMin : durationFromEnd(entry)
}

export function normalizeFeedingTimes<T extends FeedingTimes>(entry: T): T {
  if (!entry.endTime || entry.durationMin !== undefined) return entry
  const durationMin = durationFromEnd(entry)
  return durationMin === undefined ? entry : {...entry,durationMin}
}

export const careDate = z.string().refine(validDate)
export const storedTimeZone = z.string().max(100).refine(value=>{
  try { new Intl.DateTimeFormat('en',{timeZone:value}); return true } catch { return false }
})

export function stripCarePhoto(entry: CareEntry): CareEntry {
  if (entry.kind !== 'diaper' || !('photo' in entry)) return entry
  const { photo: _, ...rest } = entry
  return rest
}

export function dateInZone(date:Date,timeZone?:string) {
  if (!timeZone) return todayISO(date)
  const parts = new Intl.DateTimeFormat('en',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date)
  return ['year','month','day'].map(type=>parts.find(part=>part.type===type)?.value).join('-')
}
export function describeCare(entry:CareEntry) {
  if (entry.kind==='diaper') {
    const parts: string[] = []
    if (entry.diaperType!=='poop' && entry.urineColor) {
      parts.push(`소변 ${urineColorLabels[entry.urineColor]}`)
    }
    if (entry.diaperType!=='pee' && entry.color) {
      parts.push(entry.diaperType==='both' && entry.urineColor ? `대변 ${colorLabels[entry.color]}` : colorLabels[entry.color])
    }
    return `${diaperLabels[entry.diaperType]} 기저귀${parts.length?' · '+parts.join(' · '):''}`
  }
  const durationMin=feedingDurationMin(entry)
  return [feedingLabels[entry.method],entry.amountMl===undefined?'':`${entry.amountMl}mL`,durationMin===undefined?'':`${durationMin}분`].filter(Boolean).join(' ')
}
export function summarizeCare(entries:CareEntry[],now=new Date(),timeZone?:string) {
  const day = dateInZone(now,timeZone)
  let feedings=0, totalMl=0, breastMinutes=0, breastCount=0, pee=0, poop=0
  let lastFeeding:Extract<CareEntry,{kind:'feeding'}>|null=null
  for (const entry of entries) {
    const time=new Date(entry.time)
    if (entry.kind==='feeding' && time<=now && (!lastFeeding || time>new Date(lastFeeding.time))) lastFeeding=entry
    if (dateInZone(time,timeZone)!==day) continue
    if (entry.kind==='feeding') {
      feedings++
      if (entry.method==='formula'||entry.method==='pumped') totalMl+=entry.amountMl??0
      else {
        breastCount++
        breastMinutes+=feedingDurationMin(entry)??0
      }
    } else {
      if (entry.diaperType!=='poop') pee++
      if (entry.diaperType!=='pee') poop++
    }
  }
  const elapsedMinutes=lastFeeding?Math.floor((now.getTime()-Date.parse(lastFeeding.time))/60000):null
  return {date:day,feedings,totalMl,breastMinutes,breastCount,pee,poop,lastFeeding,elapsedMinutes}
}
export type CareSummary=ReturnType<typeof summarizeCare>
export function lastFeedingText(summary:CareSummary) {
  const {lastFeeding,elapsedMinutes}=summary
  if (!lastFeeding||elapsedMinutes===null) return '아직 수유 기록이 없어요.'
  const hours=Math.floor(elapsedMinutes/60), minutes=elapsedMinutes%60
  const elapsed=hours?`${hours}시간${minutes?' '+minutes+'분':''} 전`:minutes?`${minutes}분 전`:'방금'
  return `${elapsed} · ${describeCare(lastFeeding)}`
}
export const careSummaryText = (s:CareSummary) =>
  `수유 ${s.feedings}회 · 젖병 수유 ${s.totalMl}mL · 모유 ${s.breastMinutes}분 · 소변 ${s.pee}회 · 대변 ${s.poop}회`
