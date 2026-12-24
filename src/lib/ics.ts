import { leapDates, validDate, windows } from './leaps'
export function makeICS(due: string, now = new Date()) {
  if (!validDate(due)) throw new Error('출산예정일을 입력해 주세요.')
  const stamp = now.toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z')
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Agigyeol//Leap Calendar//KO','CALSCALE:GREGORIAN',
    ...windows.flatMap((_, index) => {
      const [start,end] = leapDates(due,index).map(value=>value.replace(/-/g,''))
      return ['BEGIN:VEVENT',`UID:leap-${index+1}-${due}@agigyeol.local`,`DTSTAMP:${stamp}`,`DTSTART;VALUE=DATE:${start}`,`DTEND;VALUE=DATE:${end}`,`SUMMARY:아기결 도약 ${index+1} 예상 구간`,'END:VEVENT']
    }), 'END:VCALENDAR',''].join('\r\n')
}
