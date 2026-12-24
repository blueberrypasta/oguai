import { daysBetween, todayISO, validDate } from './leaps'
import type { Profile } from './merge'

export const stageModes = ['auto', 'newborn', 'growth'] as const
export type StageMode = (typeof stageModes)[number]
export type Stage = 'newborn' | 'growth'
export const stageModeLabels: Record<StageMode, string> = {auto: '자동', newborn: '신생아', growth: '성장기'}
export const NEWBORN_DAYS = 90
export const stageModeKey = 'oguai:stage'
export const isStageMode = (value: unknown): value is StageMode => stageModes.includes(value as StageMode)

/** Days since birth (profile.birth), falling back to days since the due date. Null when neither is set. */
export function babyAgeDays(profile: Pick<Profile, 'birth' | 'due'>, now = new Date()): number | null {
  const today = todayISO(now)
  if (validDate(profile.birth)) return Math.floor(daysBetween(profile.birth, today))
  if (validDate(profile.due)) return Math.floor(daysBetween(profile.due, today))
  return null
}
/** Newborn focus for 0–90 days (or when age is unknown); growth focus from day 91. A manual mode always wins. */
export function resolveStage(mode: StageMode, profile: Pick<Profile, 'birth' | 'due'>, now = new Date()): Stage {
  if (mode !== 'auto') return mode
  const age = babyAgeDays(profile, now)
  return age === null || age <= NEWBORN_DAYS ? 'newborn' : 'growth'
}
