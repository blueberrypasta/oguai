import { z } from 'zod'
import { vaccineSchedules, type VaccineRegion } from '../data/vaccines'
import { careNote } from './care'
import { daysBetween, todayISO, validDate } from './leaps'
import type { Profile } from './merge'

export const vaccineSchema = z.object({
  scheduleId: z.string().trim().min(1).max(60).optional(),
  name: z.string().trim().min(1).max(80),
  dose: z.string().trim().min(1).max(40).optional(),
  date: z.string(),
  clinic: z.string().trim().min(1).max(80).optional(),
  lot: z.string().trim().min(1).max(60).optional(),
  note: careNote,
}).strict().refine(entry => validDate(entry.date) || (entry.date === '' && entry.scheduleId?.startsWith('prevent-')), {path:['date']})

export type VaccineEntry = z.infer<typeof vaccineSchema>
export const isValidVaccineEntry = (value: unknown): value is VaccineEntry => vaccineSchema.safeParse(value).success

export function addMonthsISO(isoDate: string, months: number): string {
  const date = new Date(isoDate)
  const day = date.getUTCDate()
  date.setUTCDate(1)
  date.setUTCMonth(date.getUTCMonth() + months + 1, 0)
  date.setUTCDate(Math.min(day, date.getUTCDate()))
  return date.toISOString().slice(0, 10)
}

type VaccineProfile = Pick<Profile, 'birth' | 'due'>
export function expectedVaccineDate(profile: VaccineProfile, months: number): string | null {
  const date = validDate(profile.birth) ? profile.birth : profile.due
  return validDate(date) ? addMonthsISO(date, months) : null
}

export function stageCompletion(stage: typeof vaccineSchedules.us[number], records: Record<string, VaccineEntry>) {
  const required = stage.items.filter(item => !item.optional)
  return { total: required.length, done: required.filter(item => Object.hasOwn(records, item.id)).length }
}

export function summarizeVaccines(region: VaccineRegion, records: Record<string, VaccineEntry>) {
  const stages = vaccineSchedules[region]
  const items = stages.flatMap(stage => stage.items)
  const required = items.filter(item => !item.optional)
  const nextStage = stages.find(stage => stage.items.some(item => !item.optional && !Object.hasOwn(records, item.id))) ?? null
  return {
    requiredTotal: required.length,
    requiredDone: required.filter(item => Object.hasOwn(records, item.id)).length,
    optionalDone: items.filter(item => item.optional && Object.hasOwn(records, item.id)).length,
    customCount: Object.keys(records).filter(id => id.startsWith('custom-')).length,
    nextStage,
  }
}

export function defaultOpenVaccineStageId(region: VaccineRegion, profile: VaccineProfile, records: Record<string, VaccineEntry>, today = todayISO()): string {
  const stages = vaccineSchedules[region]
  const incomplete = stages.filter(stage => {
    const { done, total } = stageCompletion(stage, records)
    return done < total
  })
  const reached = stages.findLastIndex(stage => {
    const date = expectedVaccineDate(profile, stage.months)
    return date !== null && date <= today
  })
  const near = incomplete.find(stage => stages.indexOf(stage) >= Math.max(0, reached))
  return (near ?? incomplete[0] ?? stages[Math.max(0, reached)]).id
}

export function daysUntilISO(targetDate: string, today = todayISO()): number {
  return daysBetween(today, targetDate)
}

export function babyAgeLabel(profile: VaccineProfile, today = todayISO()): string | null {
  const start = expectedVaccineDate(profile, 0)
  if (!start) return null
  const age = daysBetween(start, today)
  if (age < 0) return `출생 예정 D-${-age}`
  if (age < 60) return `생후 ${age}일`

  let months = (Number(today.slice(0, 4)) - Number(start.slice(0, 4))) * 12
    + Number(today.slice(5, 7)) - Number(start.slice(5, 7))
  if (addMonthsISO(start, months) > today) months--
  return `생후 ${months}개월 ${daysBetween(addMonthsISO(start, months), today)}일`
}

export function babyVaccineAnchorIndex(region: VaccineRegion, profile: VaccineProfile, records: Record<string, VaccineEntry>, today = todayISO()): number {
  const id = defaultOpenVaccineStageId(region, profile, records, today)
  return vaccineSchedules[region].findIndex(stage => stage.id === id)
}

export function overdueBeforeStageCount(region: VaccineRegion, anchorIndex: number, records: Record<string, VaccineEntry>): number {
  return vaccineSchedules[region].slice(0, anchorIndex).reduce((missing, stage) => {
    const {done, total} = stageCompletion(stage, records)
    return missing + total - done
  }, 0)
}
