import { describeCare, feedingEndMs, type CareEntry } from './care'
import { todayISO } from './leaps'
import { feedingMinute, mixedBottleDetail, mixedBottles, sessionEndMs } from './bottleSessions'

export interface GlanceLast {
  entry: CareEntry
  time: string
  endTime?: string
  dateLabel?: string
  elapsed: string
  detail: string
}

export interface GlanceTodayItem {
  entry: CareEntry
  kind: 'feeding' | 'stool' | 'pee'
  category: '수유' | '대변' | '소변'
  time: string
  endTime?: string
  detail: string
}

export interface GlanceData {
  lastFeeding: GlanceLast | null
  lastStool: GlanceLast | null
  lastPee: GlanceLast | null
  today: GlanceTodayItem[]
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function formatHHMM(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

export function formatElapsedKo(diffMs: number): string {
  const min = Math.floor(diffMs / 60000)
  if (min < 1) return '방금 전'
  if (min < 60) return `${min}분 전`
  const hours = Math.floor(min / 60)
  const remMin = min % 60
  if (hours < 24) return remMin ? `${hours}시간 ${remMin}분 전` : `${hours}시간 전`
  return `${Math.floor(hours / 24)}일 전`
}

function formatDateLabel(date: Date, now: Date, today: string, yesterday: string): string | undefined {
  const iso = todayISO(date)
  if (iso === today) return undefined
  if (iso === yesterday) return '어제'
  if (date.getFullYear() === now.getFullYear()) return `${date.getMonth() + 1}월 ${date.getDate()}일`
  return `${date.getFullYear()}.${date.getMonth() + 1}.${date.getDate()}`
}

export function formatCareDetail(entry: CareEntry): string {
  const text = describeCare(entry)
  if (entry.kind !== 'diaper') return text
  if (entry.diaperType === 'both') return text.replace('둘 다 기저귀', '대변+소변')
  if (entry.diaperType === 'pee') return text.replace(/^소변 /, '')
  return entry.color ? text.replace(/^대변 기저귀\s*·\s*/, '') : '기저귀'
}

export function buildGlance(entries: CareEntry[], now: Date): GlanceData {
  const nowMs = now.getTime()
  if (!Number.isFinite(nowMs)) return { lastFeeding: null, lastStool: null, lastPee: null, today: [] }

  const today = todayISO(now)
  const yesterday = todayISO(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))

  type Parsed = { entry: CareEntry; ms: number; date: Date; kind: GlanceTodayItem['kind'] }
  const valid: Parsed[] = []

  for (const entry of entries) {
    const ms = Date.parse(entry.time)
    if (!Number.isFinite(ms) || ms > nowMs) continue
    const kind = entry.kind === 'feeding' ? 'feeding' : entry.diaperType === 'pee' ? 'pee' : 'stool'
    valid.push({ entry, ms, date: new Date(ms), kind })
  }

  valid.sort((a, b) => b.ms - a.ms)

  const toLast = (item: Parsed | undefined): GlanceLast | null => {
    if (!item) return null
    return {
      entry: item.entry,
      time: formatHHMM(item.date),
      dateLabel: formatDateLabel(item.date, now, today, yesterday),
      elapsed: formatElapsedKo(nowMs - item.ms),
      detail: item.kind === 'pee' ? describeCare(item.entry) : formatCareDetail(item.entry),
    }
  }

  const endFields = (ms: number | null) => ms === null ? {} : {endTime:formatHHMM(new Date(ms))}
  const latest = valid.find(item => item.kind === 'feeding')
  const lastFeeding = toLast(latest)
  if (lastFeeding && latest) {
    const sameMinute = valid.filter(item => feedingMinute(item.ms) === feedingMinute(latest.ms))
    const pair = mixedBottles(sameMinute.map(item => item.entry)).get(feedingMinute(latest.ms))
    if (pair) lastFeeding.detail = mixedBottleDetail(pair)
    Object.assign(lastFeeding,endFields(pair ? sessionEndMs([pair.formula,pair.pumped]) : feedingEndMs(latest.entry)))
  }

  return {
    lastFeeding,
    lastStool: toLast(valid.find(item => item.kind === 'stool')),
    lastPee: toLast(valid.find(({ entry }) => entry.kind === 'diaper' && entry.diaperType !== 'poop')),
    today: valid
      .filter(item => todayISO(item.date) === today)
      .map(item => ({
        entry: item.entry,
        kind: item.kind,
        category: item.kind === 'feeding' ? '수유' : item.kind === 'pee' ? '소변' : '대변',
        time: formatHHMM(item.date),
        ...endFields(feedingEndMs(item.entry)),
        detail: formatCareDetail(item.entry),
      })),
  }
}
