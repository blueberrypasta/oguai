import assert from 'node:assert/strict'
import { test } from 'node:test'
import { makeICS } from '../src/lib/ics'
test('exports ten unique all-day events with exclusive end dates',()=>{
  const calendar=makeICS('2024-02-25',new Date('2024-01-01T09:00:00.000Z'))
  const lines=calendar.split('\r\n')
  assert.equal(lines.filter(x=>x==='BEGIN:VEVENT').length,10)
  assert.equal(new Set(lines.filter(x=>x.startsWith('UID:'))).size,10)
  assert.ok(lines.includes('DTSTART;VALUE=DATE:20240328'))
  assert.ok(lines.includes('DTEND;VALUE=DATE:20240404'))
  assert.ok(lines.includes('DTSTAMP:20240101T090000Z'))
  assert.ok(calendar.endsWith('END:VCALENDAR\r\n'))
  assert.throws(()=>makeICS('2035-02-30'))
})
