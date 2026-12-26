import { summarizeSleep } from './sleeps'
import { latestHeight } from './heights'
import { leaps } from '../data/leaps'
import { careSummaryText,describeCare,feedingEndMs,lastFeedingText,type CareSummary } from './care'
import { addDays,phase,todayISO } from './leaps'
import { liveEntries,type AppState } from './merge'
import { describeTemp,feverAlert,formatElapsedMin,liveTemps,tempStatus,tempStatusLabels,FEVER_WINDOW_MS } from './temps'

const singleLine = (text: string, limit: number) => text.replace(/\s+/g,' ').trim().slice(0,limit)

export function buildBabyContext(state: AppState, now: Date, age: string, actual: ReturnType<typeof phase>, careSummary: CareSummary) {
  const today = todayISO(now)
  const firstDay = addDays(today,-6)
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const minutesFromUtc = -now.getTimezoneOffset()
  const pad = (value: number) => String(value).padStart(2,'0')
  const offset = (minutesFromUtc<0?'-':'+') + pad(Math.floor(Math.abs(minutesFromUtc)/60)) + ':' + pad(Math.abs(minutesFromUtc)%60)
  const dateTime = (date: Date) => `${todayISO(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}`
  const inRange = (time: number) => Number.isFinite(time) && todayISO(new Date(time))>=firstDay && todayISO(new Date(time))<=today
  const profile = state.profile.value
  const sleep = summarizeSleep(state.sleeps, now)
  const height = latestHeight(liveEntries(state.heights??{}).map(([,entry])=>entry), now)
  const fever = feverAlert(state.temps, now)
  const tempLines = fever ? [
    `⚠ 최근 24시간 체온·약 기록 ${fever.count}건 (발열 케어 중)`,
    ...(fever.latest ? [`마지막 체온: ${describeTemp(fever.latest.entry)} · ${tempStatusLabels[fever.latest.status]} · ${formatElapsedMin(fever.latest.elapsedMin)}${fever.deltaC===null?'':` · 직전 대비 ${fever.deltaC>0?'+':''}${fever.deltaC}°C`}`] : []),
    ...(fever.lastMedicine ? [`마지막 약: ${fever.lastMedicine.medicine}${fever.lastMedicine.dose?' '+fever.lastMedicine.dose:''} · ${formatElapsedMin(fever.lastMedicine.elapsedMin)}`] : []),
    ...liveTemps(state.temps).filter(({entry})=>+now-Date.parse(entry.time)<=FEVER_WINDOW_MS&&Date.parse(entry.time)<=+now).slice(0,12)
      .map(({id,entry})=>`[${id}] ${dateTime(new Date(entry.time))} | ${describeTemp(entry)}${entry.tempC===undefined?'':` (${tempStatusLabels[tempStatus(entry.tempC)]})`}${entry.note?` | ${singleLine(entry.note,100)}`:''}`),
  ] : []
  const vaccines = liveEntries(state.vaccines ?? {}).sort(([, a], [, b]) => b.date.localeCompare(a.date))
  const latestVaccine = vaccines[0]?.[1]
  const header = [
    `현재 시각: ${dateTime(now)} (${timeZone}, ${offset})`,
    `아기: ${singleLine(profile?.name??'',60)||'미설정'} · 예정일: ${profile?.due||'미설정'} · 출생: ${profile?.birth||'미설정'} ${profile?.birthTime??''}`.trimEnd(),
    `${age} · ${actual.index<0?'도약 준비 중':`도약 ${actual.index+1} · ${leaps[actual.index].title}`}`,
    `오늘 돌봄: ${careSummaryText(careSummary)}`,
    `오늘 수면: ${sleep.totalMin}분 · 낮잠 ${sleep.napCount}회 · 밤잠 ${sleep.nightCount}회${sleep.averageWakeMin===null?'':` · 평균 깨어있던 시간 ${sleep.averageWakeMin}분`}`,
    ...(height?[`최근 키: ${height.heightCm}cm · ${dateTime(new Date(height.time))}`]:[]),
    `최근 수유: ${lastFeedingText(careSummary)}`,
    ...tempLines,
    ...(latestVaccine ? [`예방접종 기록: ${vaccines.length}건 (최근: ${singleLine(latestVaccine.name, 80)} · ${latestVaccine.date})`] : []),
  ].join('\n')
  const care = liveEntries(state.care??{}).map(([id,entry])=>({id,entry,time:Date.parse(entry.time)}))
    .filter(({time})=>inRange(time)).sort((a,b)=>b.time-a.time).slice(0,60)
    .map(({id,entry,time})=>{
      const endMs=feedingEndMs(entry)
      const end=endMs===null?null:new Date(endMs)
      const range=`${dateTime(new Date(time))}${end?`~${pad(end.getHours())}:${pad(end.getMinutes())}`:''}`
      return `[${id}] ${range} | ${describeCare(entry)}${entry.note?` | ${singleLine(entry.note,100)}`:''}`
    })
  const diary = liveEntries(state.diary).filter(([,entry])=>inRange(entry.created))
    .sort(([,a],[,b])=>b.created-a.created).slice(0,20)
    .map(([id,entry])=>`[${id}] ${dateTime(new Date(entry.created))} | ${entry.type} | ${singleLine(entry.text,120)}`)
  const careHeading = '\n\n최근 7일 돌봄 기록'
  const diaryHeading = '\n\n최근 7일 일기'
  let remaining = 7500-header.length-careHeading.length-diaryHeading.length
  const section = (lines: string[], budget: number) => {
    let out = ''
    for (const line of lines.length?lines:['기록 없음']) {
      if (out.length+line.length+1>budget) break
      out+='\n'+line
    }
    return out
  }
  const diarySection = section(diary,Math.min(3000,remaining))
  remaining-=diarySection.length
  return header+careHeading+section(care,remaining)+diaryHeading+diarySection
}
