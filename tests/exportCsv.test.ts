import assert from 'node:assert/strict'
import { test } from 'node:test'
import { exportCareCsv } from '../src/lib/exportCsv'
import { emptyState,type AppState } from '../src/lib/merge'

test('empty CSV has a UTF-8 BOM and a header only',()=>{
  const csv=exportCareCsv(emptyState())
  assert.equal(Buffer.from(csv).subarray(0,3).toString('hex'),'efbbbf')
  assert.match(csv,/^\uFEFFdate,kind,start_time,.*note\r\n$/)
  assert.equal(csv.split('\r\n').length,2)
})

test('CSV quotes commas, quotes and multiline Korean notes',()=>{
  const csv=exportCareCsv({...emptyState(),pumps:{sample:{at:1,value:{
    time:'2024-01-01T00:00:00Z',note:'첫째, "둘째"\n셋째',
  }}}})
  assert.ok(csv.includes('"첫째, ""둘째""\n셋째"'))
})

test('CSV neutralizes formula prefixes and leading whitespace and control characters',()=>{
  for (const prefix of ['=','+','-','@','  =','\t+','\u00A0@','\n-','\r','\t']) {
    const note=prefix+'SAMPLE'
    const csv=exportCareCsv({...emptyState(),temps:{sample:{at:1,value:{
      time:'2024-01-01T00:00:00Z',medicine:note,dose:note,note,
    }}}})
    assert.ok(csv.includes(`"'${note}","'${note}","'${note}"`),JSON.stringify(prefix))
  }
})

test('CSV exports five live record kinds, sorts by instant and filters inclusive local dates',()=>{
  const state:AppState={
    ...emptyState(),
    care:{
      feeding:{at:1,value:{kind:'feeding',method:'formula',time:'2024-01-02T01:00:00Z',durationMin:20}},
      diaper:{at:1,value:{kind:'diaper',diaperType:'pee',time:'2024-01-01T07:59:59Z'}},
      removed:{at:2,value:null},
    },
    pumps:{pump:{at:1,value:{time:'2024-01-01T02:30:00-08:00',side:'right',amountMl:0}}},
    sleeps:{sleep:{at:1,value:{start:'2024-01-01T08:00:00Z',end:'2024-01-01T10:00:00Z',kind:'nap'}}},
    temps:{temp:{at:1,value:{time:'2024-01-02T08:00:00Z',tempC:37}}},
  }
  const readKinds=(csv:string)=>csv.trimEnd().split('\r\n').slice(1).map(line=>line.split(',')[1])
  assert.deepEqual(readKinds(exportCareCsv(state)),['"diaper"','"sleep"','"pumping"','"feeding"','"temperature"'])
  const range={from:'2024-01-01',to:'2024-01-01',timeZone:'America/Los_Angeles'}
  const csv=exportCareCsv(state,range)
  assert.deepEqual(readKinds(csv),['"sleep"','"pumping"','"feeding"'])
  assert.ok(csv.includes('"2024-01-02T01:20:00.000Z","20"'))
  assert.ok(csv.includes('"0"'))
  assert.deepEqual(readKinds(exportCareCsv(state,{to:range.to,timeZone:range.timeZone})),['"diaper"','"sleep"','"pumping"','"feeding"'])
  assert.throws(()=>exportCareCsv(state,{from:'2024-01-03',to:'2024-01-01'}),RangeError)
  assert.throws(()=>exportCareCsv(state,{from:'2024-02-30'}),RangeError)
})
