export const windows = [[4.5,5.5],[7.5,9.5],[11.5,12.5],[14.5,19.5],[22.5,26.5],[33.5,37.5],[41.5,46.5],[50.5,55.5],[59.5,64.5],[70.5,75.5]] as const
const dayMs = 86400000
export function todayISO(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 10)
}
export function validDate(value: string) {
  const ms = Date.parse(value)
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(ms) && new Date(ms).toISOString().slice(0,10) === value
}
export const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / dayMs
export const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * dayMs).toISOString().slice(0,10)
export function phase(due: string, today = todayISO()) {
  const age = validDate(due) ? daysBetween(due, today) : null
  const index = age === null ? -1 : windows.findLastIndex(([start]) => age >= start * 7)
  const storm = index >= 0 && age! < windows[index][1] * 7
  const next = storm ? windows[index][1] : windows[index+1]?.[0]
  return { age, index, storm, remaining: age === null || next === undefined ? null : Math.ceil(next * 7 - age) }
}
export function leapDates(due: string, index: number) {
  const [start, end] = windows[index]
  return [addDays(due, Math.ceil(start*7)), addDays(due, Math.ceil(end*7))]
}

export function babyLeapAnchorIndex(actual: ReturnType<typeof phase>): number {
  return Math.max(0, actual.index)
}
