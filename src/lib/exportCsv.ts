import { dateInZone, feedingDurationMin, feedingEndMs } from './care'
import { validDate } from './leaps'
import { liveEntries, type AppState } from './merge'
import { sleepDurationMin } from './sleeps'

export type CsvDateRange = { from?: string; to?: string; timeZone?: string }

const columns = [
  'date', 'kind', 'start_time', 'end_time', 'duration_min', 'amount_ml',
  'feeding_method', 'diaper_type', 'urine_color', 'stool_color', 'pump_side',
  'sleep_kind', 'temperature_c', 'temperature_method', 'medicine', 'dose', 'note',
] as const
type Column = typeof columns[number]
type Row = Pick<Record<Column,string>, 'kind' | 'start_time'> &
  Partial<Record<Column, string | number>>

function csvCell(value: string | number | undefined): string {
  let cell = String(value ?? '')
  if (typeof value === 'string' && /^(?:[\s\u0000-\u001f]*[=+@-]|[\t\r\n])/.test(cell)) {
    cell = "'" + cell
  }
  return '"' + cell.replaceAll('"', '""') + '"'
}

/** Export live records by their start date, inclusive, earliest first. */
export function exportCareCsv(state: AppState, {from, to, timeZone}: CsvDateRange = {}): string {
  if ((from && !validDate(from)) || (to && !validDate(to)) || (from && to && from > to)) {
    throw new RangeError('Invalid CSV date range')
  }
  const zone = timeZone ?? state.profile.value?.timeZone ?? 'UTC'
  const rows:Row[] = []
  for (const [,entry] of liveEntries(state.care ?? {})) {
    const base = {kind:entry.kind,start_time:entry.time,note:entry.note}
    if (entry.kind === 'feeding') {
      const end = feedingEndMs(entry)
      rows.push({...base,end_time:end===null?undefined:new Date(end).toISOString(),
        duration_min:feedingDurationMin(entry),amount_ml:entry.amountMl,feeding_method:entry.method})
    } else {
      rows.push({...base,diaper_type:entry.diaperType,urine_color:entry.urineColor,stool_color:entry.color})
    }
  }
  for (const [,entry] of liveEntries(state.pumps ?? {})) {
    rows.push({kind:'pumping',start_time:entry.time,amount_ml:entry.amountMl,pump_side:entry.side,note:entry.note})
  }
  for (const [,entry] of liveEntries(state.sleeps ?? {})) {
    rows.push({kind:'sleep',start_time:entry.start,end_time:entry.end,
      duration_min:entry.end?sleepDurationMin(entry):undefined,sleep_kind:entry.kind,note:entry.note})
  }
  for (const [,entry] of liveEntries(state.temps ?? {})) {
    rows.push({kind:'temperature',start_time:entry.time,temperature_c:entry.tempC,temperature_method:entry.method,
      medicine:entry.medicine,dose:entry.dose,note:entry.note})
  }
  const lines = rows.sort((a,b)=>Date.parse(a.start_time)-Date.parse(b.start_time)).flatMap(row=>{
    const date = dateInZone(new Date(row.start_time),zone)
    if ((from && date < from) || (to && date > to)) return []
    return [columns.map(column=>csvCell(column==='date'?date:row[column])).join(',')]
  })
  return '\uFEFF' + [columns.join(','),...lines].join('\r\n') + '\r\n'
}
