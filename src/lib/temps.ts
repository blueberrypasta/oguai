import { z } from 'zod'
import { careNote, isoTime } from './care'
import type { RecordValue } from './merge'

export const tempMethods = ['forehead', 'ear', 'armpit', 'rectal', 'oral', 'other'] as const
export const tempMethodLabels: Record<(typeof tempMethods)[number], string> = {
  forehead: '이마', ear: '귀', armpit: '겨드랑이', rectal: '항문', oral: '구강', other: '기타',
}
export const tempFields = {
  tempC: z.number().min(30).max(45).optional(),
  method: z.enum(tempMethods).optional(),
  medicine: z.string().trim().min(1).max(80).optional(),
  dose: z.string().trim().min(1).max(40).optional(),
}
/** A temperature reading and/or a fever-medicine dose. At least one of tempC / medicine is required. */
export const tempSchema = z.object({
  time: isoTime,
  ...tempFields,
  note: careNote,
  source: z.enum(['app', 'gemini', 'mcp', 'shortcut']).optional(),
}).strict().refine(entry => entry.tempC !== undefined || entry.medicine !== undefined)
export type TempEntry = z.infer<typeof tempSchema>
export const isValidTempEntry = (value: unknown): value is TempEntry => tempSchema.safeParse(value).success

export const FEVER_WINDOW_MS = 24 * 3600000
export const cToF = (c: number) => Math.round((c * 9 / 5 + 32) * 10) / 10
export const formatTempC = (c: number) => (Math.round(c * 10) / 10).toFixed(1)

export type TempStatus = 'low' | 'normal' | 'mild' | 'fever'
export const tempStatusLabels: Record<TempStatus, string> = {low: '저체온', normal: '정상', mild: '미열', fever: '발열'}
/** Thresholds: <36.0 low, <37.5 normal, <38.0 mild, >=38.0 fever. */
export function tempStatus(c: number): TempStatus {
  return c < 36 ? 'low' : c < 37.5 ? 'normal' : c < 38 ? 'mild' : 'fever'
}

export type TempRecord = {id: string; entry: TempEntry}
export type FeverAlert = {
  latest: {id: string; entry: TempEntry & {tempC: number}; status: TempStatus; fahrenheit: number; elapsedMin: number} | null
  /** Change versus the reading before the latest one (may be older than 24h). */
  deltaC: number | null
  lastMedicine: {id: string; medicine: string; dose?: string; time: string; elapsedMin: number} | null
  count: number
}

const at = (entry: TempEntry) => Date.parse(entry.time)
export function liveTemps(temps: Record<string, RecordValue<TempEntry>> = {}): TempRecord[] {
  return Object.entries(temps).flatMap(([id, {value}]) => value ? [{id, entry: value}] : [])
    .sort((a, b) => at(b.entry) - at(a.entry) || a.id.localeCompare(b.id))
}

/** Returns null unless any temperature or medicine entry was logged in the last 24 hours (future-dated entries are ignored). */
export function feverAlert(temps: Record<string, RecordValue<TempEntry>> | undefined, now = new Date()): FeverAlert | null {
  const all = liveTemps(temps).filter(({entry}) => at(entry) <= +now)
  const recent = all.filter(({entry}) => +now - at(entry) <= FEVER_WINDOW_MS)
  if (!recent.length) return null
  const readings = all.filter((r): r is TempRecord & {entry: TempEntry & {tempC: number}} => r.entry.tempC !== undefined)
  const latest = readings.find(r => +now - at(r.entry) <= FEVER_WINDOW_MS) ?? null
  const previous = latest ? readings.find(r => r !== latest && r.id !== latest.id) : null
  const med = recent.find(r => r.entry.medicine !== undefined)
  const minutes = (time: number) => Math.max(0, Math.floor((+now - time) / 60000))
  return {
    latest: latest ? {
      id: latest.id, entry: latest.entry, status: tempStatus(latest.entry.tempC),
      fahrenheit: cToF(latest.entry.tempC), elapsedMin: minutes(at(latest.entry)),
    } : null,
    deltaC: latest && previous ? Math.round((latest.entry.tempC - previous.entry.tempC!) * 10) / 10 : null,
    lastMedicine: med ? {id: med.id, medicine: med.entry.medicine!, dose: med.entry.dose, time: med.entry.time, elapsedMin: minutes(at(med.entry))} : null,
    count: recent.length,
  }
}

export function describeTemp(entry: TempEntry) {
  return [
    entry.tempC !== undefined ? `${formatTempC(entry.tempC)}°C` : '',
    entry.method ? tempMethodLabels[entry.method] : '',
    entry.medicine ? `${entry.medicine}${entry.dose ? ' ' + entry.dose : ''}` : '',
  ].filter(Boolean).join(' ')
}

/** Short Korean sentence for speech/AI context. */
export function feverSpeech(alert: FeverAlert) {
  const parts: string[] = []
  if (alert.latest) {
    const {entry, status, elapsedMin} = alert.latest
    parts.push(`마지막 체온은 ${formatTempC(entry.tempC)}도 ${tempStatusLabels[status]}이고 ${formatElapsedMin(elapsedMin)}에 쟀어요.`)
  }
  if (alert.lastMedicine) parts.push(`${alert.lastMedicine.medicine} ${alert.lastMedicine.dose ? alert.lastMedicine.dose + ' ' : ''}복용은 ${formatElapsedMin(alert.lastMedicine.elapsedMin)}이에요.`)
  return parts.join(' ')
}
export function formatElapsedMin(min: number) {
  if (min < 1) return '방금'
  const h = Math.floor(min / 60), m = min % 60
  return `${h ? h + '시간' + (m ? ' ' + m + '분' : '') : m + '분'} 전`
}
