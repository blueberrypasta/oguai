import { todayISO, validDate } from './leaps.ts'

export const priorities = {
  auto:'월령에 맞게', feeding:'수유', diaper:'기저귀', sleep:'수면', pump:'유축',
  solids:'이유식', growth:'키 · 체중', vaccines:'예방·검진', temperature:'체온·약',
}
export type Priority = keyof typeof priorities
export const starts = ['today','solids','analytics','growth','vaccines','leaps','assistant','settings','mcp'] as const
export const palettes = {peach:'살구', lagoon:'바다', forest:'숲', iris:'라일락'}
export type Palette = keyof typeof palettes

export function readHome(start:string, priority:string, palette:string, legacy:string) {
  return {
    start: starts.find(id => id === start) ?? 'today',
    priority: Object.hasOwn(priorities, priority) ? priority as Priority :
      legacy === 'growth' ? 'solids' as const : legacy === 'newborn' ? 'feeding' as const : 'auto' as const,
    palette: Object.hasOwn(palettes, palette) ? palette as Palette : 'peach' as const,
  }
}
export type Home = ReturnType<typeof readHome>

// Clamp month-end birthdays to the last day of shorter months.
export function monthsOld(birth:string, now:Date) {
  const today = todayISO(now)
  if (!validDate(birth) || birth > today) return null
  const [year,month,day] = birth.split('-').map(Number)
  const last = new Date(now.getFullYear(),now.getMonth()+1,0).getDate()
  return (now.getFullYear()-year)*12 + now.getMonth()+1-month - Number(now.getDate()<Math.min(day,last))
}
export function focusFor(priority:Priority, age:number|null) {
  if (priority !== 'auto') return priority
  if (age === null || age < 6) return 'feeding'
  return age < 12 ? 'solids' : 'growth'
}
